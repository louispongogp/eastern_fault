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
    .select("is_active,roles(name)")
    .eq("id", authData.user.id)
    .single();
  if (profileError) return respond({ error: "Unable to verify administrator access." }, 500);

  const callerRole = (callerProfile.roles as { name?: string } | null)?.name;
  if (!callerProfile.is_active) return respond({ error: "Your account is disabled." }, 403);
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return respond({ error: "Request body must be valid JSON." }, 400);
  }

  const setUserActive = async (userId: string, isActive: boolean) => {
    if (userId === authData.user.id) {
      return { error: "You cannot change your own account status." };
    }

    const { data: target, error: targetError } = await adminClient
      .from("profiles")
      .select("id,email,is_active,role_id,roles(name)")
      .eq("id", userId)
      .maybeSingle();
    if (targetError) return { error: `Unable to load the user account: ${targetError.message}` };
    if (!target) return { error: "The user account was not found." };
    const targetRole = (target.roles as { name?: string } | null)?.name;

    if (!isActive && target.is_active && targetRole === "administrator") {
      const { count, error: countError } = await adminClient
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .eq("role_id", target.role_id)
        .eq("is_active", true);
      if (countError) return { error: "Unable to verify active administrator accounts." };
      if ((count ?? 0) <= 1) return { error: "The last active administrator cannot be disabled." };
    }

    const { data: technician, error: technicianError } = await adminClient
      .from("technicians")
      .select("id")
      .eq("user_id", userId)
      .maybeSingle();
    if (technicianError) return { error: `Unable to check the technician record: ${technicianError.message}` };
    if (technician && targetRole !== "technician") {
      return { error: "The linked technician record does not match the user's role." };
    }

    const updateProfile = async (active: boolean) => {
      const { error } = await adminClient.from("profiles").update({ is_active: active }).eq("id", userId);
      return error;
    };
    const updateTechnician = async (active: boolean) => {
      if (!technician) return null;
      const { error } = await adminClient.from("technicians").update({ is_active: active }).eq("id", technician.id);
      return error;
    };
    const updateAuthBan = async (active: boolean) => {
      const { error } = await adminClient.auth.admin.updateUserById(userId, {
        ban_duration: active ? "none" : "876000h",
      });
      return error;
    };

    if (!isActive) {
      const profileUpdateError = await updateProfile(false);
      if (profileUpdateError) return { error: `Unable to disable the profile: ${profileUpdateError.message}` };
      const technicianUpdateError = await updateTechnician(false);
      if (technicianUpdateError) {
        const rollbackError = await updateProfile(true);
        return { error: `Unable to disable the technician record: ${technicianUpdateError.message}${rollbackError ? ` Profile rollback also failed: ${rollbackError.message}` : ""}` };
      }
      const authUpdateError = await updateAuthBan(false);
      if (authUpdateError) {
        const technicianRollbackError = await updateTechnician(true);
        const profileRollbackError = await updateProfile(true);
        const rollbackError = technicianRollbackError || profileRollbackError;
        return { error: `Unable to disable sign-in: ${authUpdateError.message}${rollbackError ? ` Account rollback also failed: ${rollbackError.message}` : ""}` };
      }
    } else {
      const authUpdateError = await updateAuthBan(true);
      if (authUpdateError) return { error: `Unable to enable sign-in: ${authUpdateError.message}` };
      const profileUpdateError = await updateProfile(true);
      if (profileUpdateError) {
        const rollbackError = await updateAuthBan(false);
        return { error: `Unable to enable the profile: ${profileUpdateError.message}${rollbackError ? ` Sign-in rollback also failed: ${rollbackError.message}` : ""}` };
      }
      const technicianUpdateError = await updateTechnician(true);
      if (technicianUpdateError) {
        const profileRollbackError = await updateProfile(false);
        const authRollbackError = await updateAuthBan(false);
        const rollbackError = profileRollbackError || authRollbackError;
        return { error: `Unable to enable the technician record: ${technicianUpdateError.message}${rollbackError ? ` Account rollback also failed: ${rollbackError.message}` : ""}` };
      }
    }

    const { error: auditError } = await adminClient.from("audit_logs").insert({
      actor_id: authData.user.id,
      entity_type: "profile",
      entity_id: userId,
      action: isActive ? "admin_user_enabled" : "admin_user_disabled",
      details: { email: target.email, role: targetRole, technician_id: technician?.id ?? null },
    });
    return {
      success: true,
      warning: auditError ? "Account status changed, but the audit event could not be recorded." : null,
    };
  };

  if (body.action === "set_user_active") {
    if (callerRole !== "administrator") return respond({ error: "Only administrators can change account status." }, 403);
    const userId = readText(body.user_id, 36, 36);
    const isActive = body.is_active;
    if (!userId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId) || typeof isActive !== "boolean") {
      return respond({ error: "A valid user ID and account status are required." }, 400);
    }
    const result = await setUserActive(userId, isActive);
    if ("error" in result) return respond({ error: result.error }, 400);
    return respond(result);
  }

  if (body.action === "reset_user_password") {
    if (callerRole !== "administrator") return respond({ error: "Only administrators can reset user passwords." }, 403);
    const userId = readText(body.user_id, 36, 36);
    if (!userId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
      return respond({ error: "A valid user ID is required." }, 400);
    }
    if (userId === authData.user.id) return respond({ error: "Use your own account password recovery to reset your administrator password." }, 409);

    const { data: target, error: targetError } = await adminClient
      .from("profiles")
      .select("id,email,must_complete_registration")
      .eq("id", userId)
      .maybeSingle();
    if (targetError) return respond({ error: `Unable to load the user account: ${targetError.message}` }, 500);
    if (!target) return respond({ error: "The user account was not found." }, 404);

    const { data: targetAuth, error: targetAuthError } = await adminClient.auth.admin.getUserById(userId);
    if (targetAuthError || !targetAuth.user) return respond({ error: "Unable to verify the user's authentication account." }, 500);

    const temporaryPassword = typeof body.temporary_password === "string"
      && body.temporary_password.length >= 10
      && body.temporary_password.length <= 128
      ? body.temporary_password
      : null;
    if (!temporaryPassword) {
      return respond({ error: "A temporary password of at least 10 characters is required." }, 400);
    }

    const { data: updatedProfile, error: profileUpdateError } = await adminClient
      .from("profiles")
      .update({ must_complete_registration: true })
      .eq("id", userId)
      .select("id")
      .maybeSingle();
    if (profileUpdateError || !updatedProfile) {
      return respond({ error: `Unable to require a password change at next sign-in: ${profileUpdateError?.message || "The profile was not updated."}` }, 500);
    }

    const { error: passwordUpdateError } = await adminClient.auth.admin.updateUserById(userId, {
      password: temporaryPassword,
      user_metadata: {
        ...targetAuth.user.user_metadata,
        must_complete_registration: true,
      },
    });
    if (passwordUpdateError) {
      const { error: rollbackError } = await adminClient
        .from("profiles")
        .update({ must_complete_registration: target.must_complete_registration })
        .eq("id", userId);
      return respond({
        error: `Unable to reset the password: ${passwordUpdateError.message}${rollbackError ? ` The registration flag rollback also failed: ${rollbackError.message}` : ""}`,
      }, 500);
    }

    const { error: auditError } = await adminClient.from("audit_logs").insert({
      actor_id: authData.user.id,
      entity_type: "profile",
      entity_id: userId,
      action: "admin_user_password_reset",
      details: { email: target.email },
    });
    return respond({
      success: true,
      temporary_password: temporaryPassword,
      warning: auditError ? "Password reset, but the audit event could not be recorded." : null,
    });
  }

  if (body.action === "set_technician_active") {
    if (callerRole !== "administrator") return respond({ error: "Only administrators can change technician status." }, 403);
    const technicianId = readText(body.technician_id, 36, 36);
    const isActive = body.is_active;
    if (!technicianId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(technicianId) || typeof isActive !== "boolean") {
      return respond({ error: "A valid technician ID and status are required." }, 400);
    }
    const { data: technician, error: technicianError } = await adminClient
      .from("technicians")
      .select("id,user_id")
      .eq("id", technicianId)
      .maybeSingle();
    if (technicianError) return respond({ error: "Unable to load the technician record." }, 500);
    if (!technician) return respond({ error: "The technician record was not found." }, 404);
    if (technician.user_id) {
      const result = await setUserActive(technician.user_id, isActive);
      if ("error" in result) return respond({ error: result.error }, 400);
      return respond(result);
    }
    const { error: updateError } = await adminClient
      .from("technicians")
      .update({ is_active: isActive })
      .eq("id", technicianId);
    if (updateError) return respond({ error: `Unable to update technician status: ${updateError.message}` }, 500);
    const { error: auditError } = await adminClient.from("audit_logs").insert({
      actor_id: authData.user.id,
      entity_type: "technician",
      entity_id: technicianId,
      action: isActive ? "admin_technician_enabled" : "admin_technician_disabled",
    });
    return respond({
      success: true,
      warning: auditError ? "Technician status changed, but the audit event could not be recorded." : null,
    });
  }

  if (body.action === "set_user_role") {
    if (callerRole !== "administrator") return respond({ error: "Only administrators can change user roles." }, 403);
    const userId = readText(body.user_id, 36, 36);
    const nextRole = typeof body.role === "string" && roleNames.has(body.role) ? body.role : null;
    if (!userId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId) || !nextRole) {
      return respond({ error: "A valid user ID and role are required." }, 400);
    }
    if (userId === authData.user.id) return respond({ error: "You cannot change your own administrator role." }, 409);

    const { data: target, error: targetError } = await adminClient
      .from("profiles")
      .select("id,full_name,email,phone,district_name,role_id,is_active,roles(name)")
      .eq("id", userId)
      .maybeSingle();
    if (targetError) return respond({ error: "Unable to load the user account." }, 500);
    if (!target) return respond({ error: "The user account was not found." }, 404);
    const currentRole = (target.roles as { name?: string } | null)?.name;
    if (currentRole === nextRole) return respond({ success: true });

    if (currentRole === "administrator" && target.is_active) {
      const { count, error: countError } = await adminClient
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .eq("role_id", target.role_id)
        .eq("is_active", true);
      if (countError) return respond({ error: "Unable to verify active administrator accounts." }, 500);
      if ((count ?? 0) <= 1) return respond({ error: "The last active administrator cannot be reassigned." }, 409);
    }

    const { data: roleRecord, error: roleLookupError } = await adminClient
      .from("roles")
      .select("id")
      .eq("name", nextRole)
      .single();
    if (roleLookupError || !roleRecord) return respond({ error: "The requested role could not be loaded." }, 500);

    const { data: linkedTechnician, error: linkedTechnicianError } = await adminClient
      .from("technicians")
      .select("id")
      .eq("user_id", userId)
      .maybeSingle();
    if (linkedTechnicianError) return respond({ error: "Unable to check the technician directory." }, 500);

    const { error: roleUpdateError } = await adminClient
      .from("profiles")
      .update({ role_id: roleRecord.id })
      .eq("id", userId);
    if (roleUpdateError) return respond({ error: `Unable to update user role: ${roleUpdateError.message}` }, 500);

    let technicianUpdateError: string | null = null;
    if (nextRole === "technician") {
      const details = {
        user_id: userId,
        full_name: target.full_name || "Unnamed technician",
        email: target.email,
        phone: target.phone,
        district_name: target.district_name,
        is_active: target.is_active,
      };
      if (linkedTechnician) {
        const { error } = await adminClient.from("technicians").update(details).eq("id", linkedTechnician.id);
        technicianUpdateError = error?.message ?? null;
      } else {
        const { data: matches, error: matchError } = await adminClient.from("technicians")
          .select("id")
          .eq("full_name", details.full_name)
          .is("user_id", null)
          .limit(2);
        if (matchError) {
          technicianUpdateError = matchError.message;
        } else if (matches && matches.length > 1) {
          technicianUpdateError = "Multiple unlinked technician records match this user's name.";
        } else {
          const result = matches?.length === 1
            ? await adminClient.from("technicians").update(details).eq("id", matches[0].id)
            : await adminClient.from("technicians").insert(details);
          technicianUpdateError = result.error?.message ?? null;
        }
      }
    } else if (linkedTechnician) {
      const { error } = await adminClient.from("technicians").update({ is_active: false }).eq("id", linkedTechnician.id);
      technicianUpdateError = error?.message ?? null;
    }

    if (technicianUpdateError) {
      const { error: rollbackError } = await adminClient.from("profiles").update({ role_id: target.role_id }).eq("id", userId);
      return respond({
        error: `The technician directory could not be synchronized: ${technicianUpdateError}${rollbackError ? ` The profile role rollback also failed: ${rollbackError.message}` : " The profile role was rolled back."}`,
      }, 500);
    }

    const { error: auditError } = await adminClient.from("audit_logs").insert({
      actor_id: authData.user.id,
      entity_type: "profile",
      entity_id: userId,
      action: "user_role_changed",
      details: { email: target.email, from: currentRole, to: nextRole },
    });
    return respond({
      success: true,
      warning: auditError ? "User role changed, but the audit event could not be recorded." : null,
    });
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

    if (!fullName || !email || !email.includes("@") || !staffId || !districtName || !phone || !designation || !password || !role) {
      return respond({ error: "Enter valid account details and an initial password of at least 10 characters." }, 400);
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

    if (role === "technician") {
      const { data: existingTechnicians, error: technicianLookupError } = await adminClient.from("technicians")
        .select("id")
        .eq("full_name", fullName)
        .is("user_id", null)
        .limit(2);
      let technicianError = technicianLookupError?.message ?? null;
      if (!technicianError && existingTechnicians && existingTechnicians.length > 1) {
        technicianError = "Multiple unlinked technician records match this name.";
      } else if (!technicianError) {
        const technicianDetails = {
          user_id: created.user.id,
          full_name: fullName,
          email,
          phone,
          district_name: districtName,
        };
        const technicianResult = existingTechnicians?.length === 1
          ? await adminClient.from("technicians").update(technicianDetails).eq("id", existingTechnicians[0].id).select("id").maybeSingle()
          : await adminClient.from("technicians").insert(technicianDetails).select("id").single();
        technicianError = technicianResult.error?.message ?? (technicianResult.data ? null : "The technician record was not saved.");
      }

      if (technicianError) {
        const { error: technicianCleanupError } = await adminClient.from("technicians").delete().eq("user_id", created.user.id);
        const { error: accountCleanupError } = await adminClient.auth.admin.deleteUser(created.user.id);
        return respond({
          error: technicianCleanupError || accountCleanupError
            ? "The technician record could not be created and account rollback was incomplete. Contact an administrator."
            : `The technician record could not be created, so the new account was rolled back: ${technicianError}`,
        }, 500);
      }
    }

    const { error: auditError } = await adminClient.from("audit_logs").insert({
      actor_id: authData.user.id,
      entity_type: "profile",
      entity_id: created.user.id,
      action: "admin_user_created",
      details: { email, role },
    });

    return respond({
      user: { id: created.user.id, email },
      warning: auditError ? "Account created, but the audit event could not be recorded. Notify your system administrator." : null,
    });
  }

  if (body.action === "delete_technician") {
    if (callerRole !== "administrator") return respond({ error: "Only administrators can delete technicians." }, 403);

    const technicianId = readText(body.technician_id, 36, 36);
    if (!technicianId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(technicianId)) {
      return respond({ error: "A valid technician ID is required." }, 400);
    }

    const { data: technician, error: technicianLookupError } = await adminClient
      .from("technicians")
      .select("id,user_id,full_name,email")
      .eq("id", technicianId)
      .maybeSingle();
    if (technicianLookupError) return respond({ error: "Unable to load the technician record." }, 500);
    if (!technician) return respond({ error: "The technician record was not found." }, 404);
    if (technician.user_id === authData.user.id) return respond({ error: "You cannot delete your own administrator account." }, 409);

    if (technician.user_id) {
      const { data: linkedProfile, error: linkedProfileError } = await adminClient
        .from("profiles")
        .select("roles(name)")
        .eq("id", technician.user_id)
        .maybeSingle();
      if (linkedProfileError) return respond({ error: "Unable to verify the linked account role." }, 500);
      const linkedRole = (linkedProfile?.roles as { name?: string } | null)?.name;
      if (linkedRole && linkedRole !== "technician") {
        return respond({ error: "The linked account is not a technician account and was not deleted." }, 409);
      }
    }

    const { count: assignedTickets, error: ticketCountError } = await adminClient
      .from("tickets")
      .select("id", { count: "exact", head: true })
      .eq("assigned_technician_id", technician.id);
    if (ticketCountError) return respond({ error: "Unable to check tickets assigned to this technician." }, 500);

    let accountDeleted = false;
    if (technician.user_id) {
      const { error: accountDeleteError } = await adminClient.auth.admin.deleteUser(technician.user_id);
      if (accountDeleteError) return respond({ error: `Unable to delete the linked account: ${accountDeleteError.message}` }, 500);
      accountDeleted = true;
    }

    const { data: deletedTechnician, error: technicianDeleteError } = await adminClient
      .from("technicians")
      .delete()
      .eq("id", technician.id)
      .select("id")
      .maybeSingle();
    if (technicianDeleteError || !deletedTechnician) {
      return respond({
        error: accountDeleted
          ? `The linked account was deleted, but the technician record could not be removed: ${technicianDeleteError?.message || "Record not found."}`
          : `The technician record could not be removed: ${technicianDeleteError?.message || "Record not found."}`,
      }, 500);
    }

    const { error: auditError } = await adminClient.from("audit_logs").insert({
      actor_id: authData.user.id,
      entity_type: "technician",
      entity_id: technician.id,
      action: "admin_technician_deleted",
      details: {
        full_name: technician.full_name,
        email: technician.email,
        linked_user_id: technician.user_id,
        account_deleted: accountDeleted,
        assigned_tickets_unassigned: assignedTickets ?? 0,
      },
    });

    return respond({
      success: true,
      accountDeleted,
      unassignedTickets: assignedTickets ?? 0,
      warning: auditError ? "Technician was deleted, but the audit event could not be recorded." : null,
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
