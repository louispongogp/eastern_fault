drop policy if exists "Anyone can request staff access" on public.access_requests;
drop policy if exists "Administrators update access requests" on public.access_requests;

revoke insert, update on table public.access_requests from anon, authenticated;
