# Eastern Operation FaultHub

Responsive fault reporting and field-operations dashboard for Electricity Company of Ghana teams. The frontend runs with realistic demo data by default; configure Supabase to enable authentication and persistent, role-restricted records.

## Run locally

1. Install Node.js 20+.
2. Run `npm install`.
3. Run `npm run dev` and open the local Vite URL.
4. Run `npm run build` for a production build.

## Connect Supabase

1. Create a Supabase project.
2. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. The anon key is intended for browser use; never put a service-role key in the frontend.
3. Apply the migrations in order: `202612120001_initial_schema.sql`, `202612120002_admin_managed_accounts.sql`, `202612140001_disable_access_request_workflow.sql`, `202612140002_add_ticket_district.sql`, then `202612140003_admin_ticket_crud.sql`. They create the relational schema, seed data, RLS policies, audit triggers, private uploads, account setup, ticket district field, and administrator ticket archive controls.
4. In Supabase Authentication settings, disable public user sign-ups. Only workspace administrators can create accounts; staff should contact an administrator for access.
5. Create `louispongogp@gmail.com` in Supabase Authentication, then promote that account using the Supabase SQL editor:

   ```sql
   update public.profiles
   set role_id = (select id from public.roles where name = 'administrator')
   where id = (select id from auth.users where email = 'louispongogp@gmail.com');
   ```

6. Deploy the secure account function with `supabase functions deploy account-management`. It verifies the caller's administrator role server-side and uses the Supabase service-role key only inside the Edge Function. Never put that key in frontend environment variables.
7. Administrators create accounts from **Users & roles**. The username is the user's work email; the administrator sets the initial password. Users must change it and complete their staff profile at first sign-in. Share initial passwords through a secure channel.
8. Link technician accounts to seeded technician rows through the Supabase SQL editor when needed:

   ```sql
   update public.technicians
   set user_id = (select id from auth.users where email = 'technician@example.com')
   where email = 'michael.chen@example.utility';
   ```

9. In Supabase Authentication URL Configuration, set the production site URL and allow the production redirect `https://eastern-fault.vercel.app/` plus your local Vite URLs (`http://localhost:5173/` and `http://127.0.0.1:5173/`). Password reset links and OAuth sign-in depend on these allowed redirect URLs.
10. To enable Microsoft sign-in, configure the Azure provider in Supabase Authentication and add the Supabase callback URL to the Microsoft app registration. Microsoft OAuth uses Supabase's `azure` provider.
11. The sign-in page sends password reset links through Supabase Auth email. Configure custom SMTP in Supabase for reliable delivery; check spam folders and Auth email logs when messages do not arrive.

The sign-in page does not accept access requests or create accounts. Existing access-request records are retained in the database, but the app no longer displays or processes them.
District selections include Regional Office, Koforidua, Tafo, Asesewa, Suhum, Nkawkaw, Mpraeso, Donkorkrom, New Abirem, Kade, Akwatia, Asamakese, and Akim Oda.

Restart Vite after changing `.env.local`. RLS ensures customers can see their own active tickets, technicians can access assigned active jobs, and supervisors/administrators can manage active tickets. Administrators can edit ticket report details and archive or restore tickets; archived records remain available to administrators and retain their history. Status changes, assignment events, ticket creation, ticket archiving, role changes, account provisioning, and access-request reviews are audited.

## Included workflows

- Report faults with an Eastern Region district, capture GPS, attach an image/video, and track the generated ticket ID.
- Submit transformer-specific condition details and review nearby possible duplicates before reporting.
- Search/filter tickets, view locations on an OpenStreetMap map, and open navigation directions.
- Assign technicians, update ticket status and work notes/materials/resolution, and review the electrical safety checklist before starting work.
- Export ticket data as CSV or use the printable report to save as PDF.
- Keyword-based classification and editable supervisor summaries are provided as assistance only; they do not automatically dispatch or close faults.

Email delivery requires a configured mail provider/worker to consume the notification queue. The database includes channel and delivery-status fields so SMS/WhatsApp adapters can be added without changing ticket records.
