# Eastern Operation FaultHub

Responsive fault reporting and field-operations dashboard for Electricity Company of Ghana teams. The frontend runs with realistic demo data by default; configure Supabase to enable authentication and persistent, role-restricted records.

## Run locally

1. Install Node.js 20+.
2. Run `npm install`.
3. Run `npm run dev` and open the local Vite URL.
4. Run `npm run build` for a production build.

## Install as an app

The production build includes a PWA manifest, ECG icons, and a service worker that caches the app shell and static assets for offline launch. Ticket records and authentication remain Supabase-backed and require an internet connection. Service-worker testing requires a secure context such as localhost; use `npm run build` followed by `npm run preview` to test the production PWA locally. The app can be installed from the browser menu, or from **Settings** when the browser exposes its install prompt.

## Connect Supabase

1. Create a Supabase project.
2. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. The anon key is intended for browser use; never put a service-role key in the frontend.
3. Apply the migrations in order: `202612120001_initial_schema.sql`, `202612120002_admin_managed_accounts.sql`, `202612140001_disable_access_request_workflow.sql`, `202612140002_add_ticket_district.sql`, `202612140003_admin_ticket_crud.sql`, `202612150001_technician_resolution_scope.sql`, `202612150002_user_ticket_closure.sql`, `202612150003_technician_district.sql`, and `202612150004_admin_user_activation.sql`. They create the relational schema, seed data, RLS policies, audit triggers, account setup, ticket district and archive controls, technician permissions, technician district field, and administrator-controlled account activation.
4. In Supabase Authentication settings, disable public user sign-ups. Only workspace administrators can create accounts; staff should contact an administrator for access.
5. Create `louispongogp@gmail.com` in Supabase Authentication, then promote that account using the Supabase SQL editor:

   ```sql
   update public.profiles
   set role_id = (select id from public.roles where name = 'administrator')
   where id = (select id from auth.users where email = 'louispongogp@gmail.com');
   ```

6. Deploy the secure account function with `supabase functions deploy account-management`. It verifies the caller's active administrator role server-side, provisions technician directory records with technician accounts, synchronizes role and enable/disable changes, supports administrator-initiated password resets, and supports deleting a technician and linked account. Password resets issue a temporary password and require the user to finish registration and choose a new password at the next sign-in; administrators should share temporary passwords securely and ask users to sign out first. Ticket records are preserved and become unassigned when their technician is deleted. The function uses the Supabase service-role key only inside the Edge Function. Never put that key in frontend environment variables.
7. Administrators create accounts from **Users & roles**. The username is the user's work email; the administrator sets the initial password. Users must change it and complete their staff profile at first sign-in. Administrators can reset another user's password from the user list; a generated temporary password is shown once and must be shared through a secure channel.
8. Administrators can assign a district, enable or disable a technician, and delete technicians from **Technicians**. Disabling blocks sign-in and access while keeping the directory record and assigned ticket history. Deletion removes the linked sign-in account when present; assigned tickets and their history are retained and become unassigned.
9. In Supabase Authentication URL Configuration, set the production site URL and allow the production redirect `https://eastern-fault.vercel.app/` plus your local Vite URLs (`http://localhost:5173/` and `http://127.0.0.1:5173/`). Password reset links and OAuth sign-in depend on these allowed redirect URLs.
10. To enable Microsoft sign-in, configure the Azure provider in Supabase Authentication and add the Supabase callback URL to the Microsoft app registration. Microsoft OAuth uses Supabase's `azure` provider.
11. The sign-in page sends password reset links through Supabase Auth email. Configure custom SMTP in Supabase for reliable delivery; check spam folders and Auth email logs when messages do not arrive.

The sign-in page does not accept access requests or create accounts. Existing access-request records are retained in the database, but the app no longer displays or processes them.
District selections include Regional Office, Koforidua, Tafo, Asesewa, Suhum, Nkawkaw, Mpraeso, Donkorkrom, New Abirem, Kade, Akwatia, Asamakese, and Akim Oda.

Restart Vite after changing `.env.local`. RLS ensures customers can see their own active tickets, technicians can access assigned active jobs, and supervisors/administrators can manage active tickets. Administrators can edit ticket report details and archive or restore tickets; archived records remain available to administrators and retain their history. Status changes, assignment events, ticket creation, ticket archiving, role changes, account provisioning, and access-request reviews are audited.

## Included workflows

- Report faults with an Eastern Region district, capture GPS, take a photo on mobile or attach up to five photos/videos; photos are compressed to 500 KB max and videos may be up to 20 MB.
- Submit transformer-specific condition details and review nearby possible duplicates before reporting.
- Search/filter tickets by feeder and other ticket details, view locations on an OpenStreetMap map, and open navigation directions.
- Administrators and supervisors can select multiple tickets and bulk-advance them to a status valid for every selected ticket.
- Administrators can view all user accounts, assign roles, and enable or disable accounts. Disabling a technician also disables the linked directory entry; existing tickets remain assigned for follow-up.
- Assign technicians, update ticket status and work notes/materials/resolution, and review the electrical safety checklist before starting work.
- Add compressed photos while reporting a fault or documenting resolution work.
- Export ticket data as CSV or use the printable report to save as PDF.
- Keyword-based classification and editable supervisor summaries are provided as assistance only; they do not automatically dispatch or close faults.

Email delivery requires a configured mail provider/worker to consume the notification queue. The database includes channel and delivery-status fields so SMS/WhatsApp adapters can be added without changing ticket records.
