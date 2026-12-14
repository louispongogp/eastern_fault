import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const roleNames = new Set(["customer", "technician", "supervisor", "administrator"]);

function respond(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function readText(value: unknown, minLength: number, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.trim();
  return cleaned.length >= minLength && cleaned.length <= maxLength ? cleaned : null;
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return respond({ error: "Method not allowed." }, 405);

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return respond({ error: "Sign in is required." }, 401);

  const projectUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!projectUrl || !serviceRoleKey) return respond({ error: "Account provisioning is not configured on the server." }, 500);

  const adminClient = createClient(projectUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const token = authorization.slice("Bearer ".length);
  const { data: authData, error: authError } = await adminClient.auth.getUser(token);
  if (authError || !authData.user) return respond({ error: "Your session is invalid or expired." }, 401);

  const { data: callerProfile, error: profileError } = await adminClient
    .from("profiles")
    .select("roles(name)")
    .eq("id", authData.user.id)
    .single();
  if (profileError) return respond({ error: "Unable to verify administrator access." }, 500);

  const callerRole = (callerProfile.roles as { name?: string } | null)?.name;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return respond({ error: "Request body must be valid JSON." }, 400);
  }

  if (body.action === "create_user") {
    if (callerRole !== "administrator") return respond({ error: "Only administrators can create accounts." }, 403);

    const fullName = readText(body.full_name, 2, 120);
    const email = readText(body.email, 5, 254)?.toLowerCase() ?? null;
    const staffId = readText(body.staff_id, 2, 80);
    const districtName = readText(body.district_name, 2, 120);
    const phone = readText(body.phone, 7, 40);
    const designation = readText(body.designation, 2, 120);
    const password = typeof body.password === "string" && body.password.length >= 10 && body.password.length <= 128
      ? body.password
      : null;
    const role = typeof body.role === "string" && roleNames.has(body.role) ? body.role : null;
    const hasAccessRequestId = body.access_request_id !== undefined && body.access_request_id !== null;
    const accessRequestId = hasAccessRequestId ? readText(body.access_request_id, 1, 80) : null;

    if (!fullName || !email || !email.includes("@") || !staffId || !districtName || !phone || !designation || !password || !role) {
      return respond({ error: "Enter valid account details and an initial password of at least 10 characters." }, 400);
    }
    if (hasAccessRequestId && !accessRequestId) return respond({ error: "The linked access request identifier is invalid." }, 400);

    if (accessRequestId) {
      const { data: accessRequest, error: requestError } = await adminClient
        .from("access_requests")
        .select("id,email,status,created_user_id")
        .eq("id", accessRequestId)
        .single();
      if (requestError || !accessRequest) return respond({ error: "The linked access request could not be found." }, 404);
      if (accessRequest.created_user_id || accessRequest.status === "rejected") {
        return respond({ error: "This access request is already linked to an account or has been declined." }, 409);
      }
      if (accessRequest.email.trim().toLowerCase() !== email) {
        return respond({ error: "The account email must match the access request." }, 400);
      }
    }

    const { data: created, error: createError } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        phone,
        staff_id: staffId,
        district_name: districtName,
        designation,
        must_complete_registration: true,
      },
    });
    if (createError || !created.user) return respond({ error: createError?.message || "The account could not be created." }, 400);

    const { data: roleRecord, error: roleLookupError } = await adminClient
      .from("roles")
      .select("id")
      .eq("name", role)
      .single();
    if (roleLookupError || !roleRecord) {
      const { error: deleteError } = await adminClient.auth.admin.deleteUser(created.user.id);
      return respond({
        error: deleteError
          ? "The account was created, but its role could not be loaded and cleanup failed. Contact an administrator."
          : "The requested role could not be loaded, so the new account was rolled back.",
      }, 500);
    }

    const { error: roleUpdateError } = await adminClient
      .from("profiles")
      .update({ role_id: roleRecord.id })
      .eq("id", created.user.id);
    if (roleUpdateError) {
      const { error: deleteError } = await adminClient.auth.admin.deleteUser(created.user.id);
      return respond({
        error: deleteError
          ? "The account was created, but its role could not be assigned and cleanup failed. Contact an administrator."
          : "The role could not be assigned, so the new account was rolled back.",
      }, 500);
    }

    if (accessRequestId) {
      const { data: linkedRequest, error: linkError } = await adminClient
        .from("access_requests")
        .update({ status: "approved", created_user_id: created.user.id, reviewed_by: authData.user.id })
        .eq("id", accessRequestId)
        .is("created_user_id", null)
        .neq("status", "rejected")
        .select("id")
        .maybeSingle();
      if (linkError || !linkedRequest) {
        const { error: deleteError } = await adminClient.auth.admin.deleteUser(created.user.id);
        if (deleteError) {
          return respond({
            error: "The account was created, but its access request could not be linked and automatic cleanup failed. Contact an administrator before retrying.",
            user: { id: created.user.id, email },
          }, 500);
        }
        return respond({ error: "The access request changed during account creation. The new account was rolled back; refresh and try again." }, 409);
      }
    }

    const { error: auditError } = await adminClient.from("audit_logs").insert({
      actor_id: authData.user.id,
      entity_type: "profile",
      entity_id: created.user.id,
      action: "admin_user_created",
      details: { email, role, access_request_id: accessRequestId },
    });

    return respond({
      user: { id: created.user.id, email },
      access_request_id: accessRequestId,
      warning: auditError ? "Account created, but the audit event could not be recorded. Notify your system administrator." : null,
    });
  }

  if (body.action === "complete_registration") {
    const fullName = readText(body.full_name, 2, 120);
    const staffId = readText(body.staff_id, 2, 80);
    const districtName = readText(body.district_name, 2, 120);
    const phone = readText(body.phone, 7, 40);
    const designation = readText(body.designation, 2, 120);
    const password = typeof body.password === "string" && body.password.length >= 10 && body.password.length <= 128
      ? body.password
      : null;
    if (!fullName || !staffId || !districtName || !phone || !designation || !password) {
      return respond({ error: "Complete every profile field and choose a password of at least 10 characters." }, 400);
    }

    const { data: profile, error: setupError } = await adminClient
      .from("profiles")
      .select("must_complete_registration")
      .eq("id", authData.user.id)
      .single();
    if (setupError) return respond({ error: "Unable to verify the registration setup for this account." }, 500);
    if (!profile.must_complete_registration) return respond({ error: "This account does not require first-sign-in registration." }, 409);

    const { error: passwordError } = await adminClient.auth.admin.updateUserById(authData.user.id, {
      password,
      user_metadata: {
        ...authData.user.user_metadata,
        full_name: fullName,
        phone,
        staff_id: staffId,
        district_name: districtName,
        designation,
        must_complete_registration: false,
      },
    });
    if (passwordError) return respond({ error: `Password update failed: ${passwordError.message}` }, 400);

    const { data: updatedProfile, error: updateError } = await adminClient
      .from("profiles")
      .update({
        full_name: fullName,
        phone,
        staff_id: staffId,
        district_name: districtName,
        designation,
        must_complete_registration: false,
      })
      .eq("id", authData.user.id)
      .eq("must_complete_registration", true)
      .select("id")
      .maybeSingle();
    if (updateError || !updatedProfile) {
      return respond({
        error: "Your password was changed, but your profile could not be completed. Stay signed in and contact your administrator.",
      }, 500);
    }

    const { error: auditError } = await adminClient.from("audit_logs").insert({
      actor_id: authData.user.id,
      entity_type: "profile",
      entity_id: authData.user.id,
      action: "first_login_registration_completed",
      details: { staff_id: staffId, district_name: districtName, designation },
    });
    return respond({
      success: true,
      warning: auditError ? "Registration completed, but the audit event could not be recorded." : null,
    });
  }

  return respond({ error: "Unsupported account action." }, 400);
});
