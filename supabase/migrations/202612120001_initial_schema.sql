create extension if not exists pgcrypto;

create type public.app_role as enum ('customer', 'technician', 'supervisor', 'administrator');
create type public.ticket_priority as enum ('Critical', 'High', 'Medium', 'Low');
create type public.ticket_status as enum (
  'New', 'Acknowledged', 'Assigned', 'In Progress', 'Awaiting Materials',
  'Resolved', 'Verified', 'Closed', 'Reopened'
);

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  name public.app_role not null unique,
  description text not null default ''
);
insert into public.roles (name, description) values
  ('customer', 'Report and track own faults'),
  ('technician', 'View assigned jobs and submit field updates'),
  ('supervisor', 'Assign, monitor, and verify tickets'),
  ('administrator', 'Manage the complete workspace')
on conflict (name) do nothing;

create sequence public.ticket_number_seq start with 1;
grant usage, select on sequence public.ticket_number_seq to authenticated;
create or replace function public.generate_ticket_code()
returns text
language sql
volatile
set search_path = public
as $$
  select 'FLT-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.ticket_number_seq')::text, 4, '0')
$$;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  phone text,
  role_id uuid not null references public.roles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email, phone, role_id)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    new.email,
    new.raw_user_meta_data ->> 'phone',
    (select id from public.roles where name = 'customer')
  );
  return new;
end;
$$;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_auth_user();

create table public.service_areas (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text,
  boundary jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  service_area_id uuid references public.service_areas(id) on delete set null,
  created_at timestamptz not null default now()
);
create table public.technicians (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references public.profiles(id) on delete set null,
  team_id uuid references public.teams(id) on delete set null,
  full_name text not null,
  phone text,
  email text unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.fault_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text,
  is_active boolean not null default true
);
create table public.fault_subcategories (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.fault_categories(id) on delete cascade,
  name text not null,
  unique (category_id, name)
);
create table public.substations (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  service_area_id uuid references public.service_areas(id) on delete set null,
  address text,
  latitude double precision,
  longitude double precision,
  created_at timestamptz not null default now()
);
create table public.feeders (
  id uuid primary key default gen_random_uuid(),
  substation_id uuid not null references public.substations(id) on delete cascade,
  name text not null,
  unique (substation_id, name)
);
create table public.transformers (
  id uuid primary key default gen_random_uuid(),
  asset_code text not null unique,
  service_area_id uuid references public.service_areas(id) on delete set null,
  substation_id uuid references public.substations(id) on delete set null,
  feeder_id uuid references public.feeders(id) on delete set null,
  location text not null,
  rating text,
  pole_platform_info text,
  latitude double precision,
  longitude double precision,
  condition text not null default 'Operational',
  created_at timestamptz not null default now()
);

create table public.tickets (
  id uuid primary key default gen_random_uuid(),
  ticket_code text not null unique default public.generate_ticket_code(),
  reporter_id uuid references public.profiles(id) on delete set null,
  reporter_name text not null,
  reporter_phone text,
  reporter_email text,
  category_id uuid not null references public.fault_categories(id),
  subcategory_id uuid references public.fault_subcategories(id) on delete set null,
  description text not null check (char_length(description) >= 10),
  severity text not null default 'Moderate' check (severity in ('Low', 'Moderate', 'Severe', 'Emergency')),
  priority public.ticket_priority not null default 'Medium',
  status public.ticket_status not null default 'New',
  address text not null,
  latitude double precision,
  longitude double precision,
  service_area_id uuid references public.service_areas(id) on delete set null,
  substation_id uuid references public.substations(id) on delete set null,
  feeder_id uuid references public.feeders(id) on delete set null,
  transformer_id uuid references public.transformers(id) on delete set null,
  transformer_reported_id text,
  transformer_reported_location text,
  transformer_rating_at_report text,
  transformer_pole_platform_info text,
  transformer_visible_damage text,
  transformer_oil_leakage boolean,
  transformer_fire_or_burning boolean,
  transformer_noise_or_overheating text,
  transformer_phase_info text,
  assigned_team_id uuid references public.teams(id) on delete set null,
  assigned_technician_id uuid references public.technicians(id) on delete set null,
  technician_notes text,
  supervisor_notes text,
  resolution text,
  materials_used text,
  reported_at timestamptz not null default now(),
  assigned_at timestamptz,
  technician_arrived_at timestamptz,
  resolved_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.ticket_attachments (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  storage_path text not null unique,
  file_name text not null,
  mime_type text not null,
  file_size bigint,
  uploaded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create table public.ticket_status_history (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  from_status public.ticket_status,
  to_status public.ticket_status not null,
  changed_by uuid references public.profiles(id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);
create table public.technician_updates (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  technician_id uuid references public.technicians(id) on delete set null,
  update_type text not null check (update_type in ('inspection', 'arrival', 'repair', 'completion', 'note')),
  notes text not null,
  created_at timestamptz not null default now()
);
create table public.materials (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  unit text not null default 'item',
  created_at timestamptz not null default now()
);
create table public.ticket_materials (
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  material_id uuid not null references public.materials(id),
  quantity numeric(12,2) not null check (quantity > 0),
  notes text,
  primary key (ticket_id, material_id)
);
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  ticket_id uuid references public.tickets(id) on delete cascade,
  event_type text not null,
  channel text not null default 'in_app' check (channel in ('in_app', 'email', 'sms', 'whatsapp')),
  title text not null,
  message text not null,
  read_at timestamptz,
  delivery_status text not null default 'pending',
  created_at timestamptz not null default now()
);
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  entity_type text not null,
  entity_id uuid,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create table public.workspace_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
create table public.access_requests (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (char_length(trim(full_name)) >= 2),
  email text not null check (position('@' in email) > 1),
  staff_id text not null check (char_length(trim(staff_id)) >= 2),
  district_name text not null check (char_length(trim(district_name)) >= 2),
  phone_number text not null check (char_length(trim(phone_number)) >= 7),
  designation text not null check (char_length(trim(designation)) >= 2),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(id) on delete set null
);

create index tickets_status_idx on public.tickets(status);
create index tickets_category_idx on public.tickets(category_id);
create index tickets_priority_idx on public.tickets(priority);
create index tickets_reported_at_idx on public.tickets(reported_at desc);
create index tickets_area_status_idx on public.tickets(service_area_id, status);
create index tickets_assigned_tech_idx on public.tickets(assigned_technician_id, status);
create index tickets_location_idx on public.tickets(latitude, longitude);
create index tickets_transformer_idx on public.tickets(transformer_id);
create index profiles_email_idx on public.profiles(email);
create index history_ticket_created_idx on public.ticket_status_history(ticket_id, created_at desc);
create index notifications_user_unread_idx on public.notifications(user_id, created_at desc) where read_at is null;

create or replace function public.current_app_role()
returns public.app_role
language sql
stable
security definer
set search_path = public
as $$
  select r.name from public.profiles p
  join public.roles r on r.id = p.role_id
  where p.id = auth.uid()
$$;

create or replace function public.is_supervisor_or_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_app_role() in ('supervisor', 'administrator'), false)
$$;

create or replace function public.handle_ticket_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.updated_at := now();
  if new.status is distinct from old.status then
    insert into public.ticket_status_history (ticket_id, from_status, to_status, changed_by)
    values (new.id, old.status, new.status, auth.uid());
    insert into public.audit_logs (actor_id, entity_type, entity_id, action, details)
    values (auth.uid(), 'ticket', new.id, 'status_changed',
      jsonb_build_object('from', old.status, 'to', new.status));
    if new.status = 'In Progress' then
      new.technician_arrived_at := coalesce(new.technician_arrived_at, now());
    elsif new.status = 'Resolved' then
      new.resolved_at := coalesce(new.resolved_at, now());
    elsif new.status = 'Closed' then
      new.closed_at := coalesce(new.closed_at, now());
    end if;
    insert into public.notifications (user_id, ticket_id, event_type, title, message)
    values (new.reporter_id, new.id, 'status_updated', 'Ticket status updated',
      'Ticket ' || new.ticket_code || ' is now ' || new.status || '.');
  end if;
  if new.assigned_technician_id is distinct from old.assigned_technician_id
    and new.assigned_technician_id is not null then
    new.assigned_at := coalesce(new.assigned_at, now());
    insert into public.audit_logs (actor_id, entity_type, entity_id, action, details)
    values (auth.uid(), 'ticket', new.id, 'technician_assigned',
      jsonb_build_object('from', old.assigned_technician_id, 'to', new.assigned_technician_id));
    insert into public.notifications (user_id, ticket_id, event_type, title, message)
    select t.user_id, new.id, 'ticket_assigned', 'Ticket assigned',
      'Ticket ' || new.ticket_code || ' has been assigned to you.'
    from public.technicians t where t.id = new.assigned_technician_id and t.user_id is not null;
  end if;
  if new.priority is distinct from old.priority then
    insert into public.audit_logs (actor_id, entity_type, entity_id, action, details)
    values (auth.uid(), 'ticket', new.id, 'priority_changed',
      jsonb_build_object('from', old.priority, 'to', new.priority));
    insert into public.notifications (ticket_id, event_type, title, message)
    values (new.id, 'priority_changed', 'Ticket priority changed',
      'Ticket ' || new.ticket_code || ' priority is now ' || new.priority || '.');
  end if;
  return new;
end;
$$;

create or replace function public.guard_ticket_updates()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  allowed_transition boolean := false;
begin
  if new.status is distinct from old.status then
    allowed_transition := case old.status
      when 'New' then new.status = 'Acknowledged'
      when 'Acknowledged' then new.status = 'Assigned'
      when 'Assigned' then new.status = 'In Progress'
      when 'In Progress' then new.status in ('Awaiting Materials', 'Resolved')
      when 'Awaiting Materials' then new.status in ('In Progress', 'Resolved')
      when 'Resolved' then new.status = 'Verified'
      when 'Verified' then new.status = 'Closed'
      when 'Closed' then new.status = 'Reopened'
      when 'Reopened' then new.status = 'Assigned'
      else false
    end;
    if not allowed_transition then
      raise exception 'Invalid ticket status transition: % to %', old.status, new.status;
    end if;
    if new.status = 'Closed' and public.current_app_role() not in ('supervisor', 'administrator') then
      raise exception 'Only a supervisor may approve ticket closure';
    end if;
    if new.status = 'Reopened' and public.current_app_role() not in ('supervisor', 'administrator') then
      raise exception 'Only a supervisor may reopen a closed ticket';
    end if;
  end if;

  if public.current_app_role() = 'technician' and (
    new.ticket_code is distinct from old.ticket_code
    or new.reporter_id is distinct from old.reporter_id
    or new.reporter_name is distinct from old.reporter_name
    or new.reporter_phone is distinct from old.reporter_phone
    or new.reporter_email is distinct from old.reporter_email
    or new.category_id is distinct from old.category_id
    or new.subcategory_id is distinct from old.subcategory_id
    or new.description is distinct from old.description
    or new.severity is distinct from old.severity
    or new.priority is distinct from old.priority
    or new.address is distinct from old.address
    or new.latitude is distinct from old.latitude
    or new.longitude is distinct from old.longitude
    or new.service_area_id is distinct from old.service_area_id
    or new.substation_id is distinct from old.substation_id
    or new.feeder_id is distinct from old.feeder_id
    or new.transformer_id is distinct from old.transformer_id
    or new.assigned_team_id is distinct from old.assigned_team_id
    or new.assigned_technician_id is distinct from old.assigned_technician_id
    or new.supervisor_notes is distinct from old.supervisor_notes
    or new.assigned_at is distinct from old.assigned_at
    or new.closed_at is distinct from old.closed_at
  ) then
    raise exception 'Technicians may only update field notes, resolution, arrival time, and ticket status';
  end if;
  return new;
end;
$$;
create or replace function public.guard_ticket_creation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.current_app_role() = 'customer' then
    if new.reporter_id is distinct from auth.uid() then
      raise exception 'Customers may only report faults for their own account';
    end if;
    new.status := 'New';
    new.assigned_team_id := null;
    new.assigned_technician_id := null;
    new.assigned_at := null;
    new.technician_arrived_at := null;
    new.resolved_at := null;
    new.closed_at := null;
  end if;
  return new;
end;
$$;
create trigger tickets_guard_creation before insert on public.tickets
for each row execute function public.guard_ticket_creation();
create trigger tickets_guard_updates before update on public.tickets
for each row execute function public.guard_ticket_updates();
create trigger tickets_audit_changes before update on public.tickets
for each row execute function public.handle_ticket_audit();

create or replace function public.guard_profile_role_changes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role_id is distinct from old.role_id
    and public.current_app_role() is distinct from 'administrator'::public.app_role then
    raise exception 'Only administrators may change user roles';
  end if;
  if new.role_id is distinct from old.role_id then
    insert into public.audit_logs (actor_id, entity_type, entity_id, action, details)
    values (auth.uid(), 'profile', new.id, 'user_role_changed',
      jsonb_build_object('from', old.role_id, 'to', new.role_id));
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger profiles_guard_role before update on public.profiles
for each row execute function public.guard_profile_role_changes();

create or replace function public.handle_new_ticket()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.ticket_status_history (ticket_id, from_status, to_status, changed_by)
  values (new.id, null, new.status, auth.uid());
  insert into public.audit_logs (actor_id, entity_type, entity_id, action, details)
  values (auth.uid(), 'ticket', new.id, 'ticket_created',
    jsonb_build_object('ticket_code', new.ticket_code, 'priority', new.priority));
  insert into public.notifications (ticket_id, event_type, title, message)
  values (new.id, case when new.priority = 'Critical' then 'critical_fault' else 'new_ticket' end,
    case when new.priority = 'Critical' then 'Critical fault reported' else 'New fault reported' end,
    'Ticket ' || new.ticket_code || ' has been reported.');
  return new;
end;
$$;
create trigger tickets_created_audit after insert on public.tickets
for each row execute function public.handle_new_ticket();

alter table public.profiles enable row level security;
alter table public.roles enable row level security;
alter table public.service_areas enable row level security;
alter table public.teams enable row level security;
alter table public.technicians enable row level security;
alter table public.fault_categories enable row level security;
alter table public.fault_subcategories enable row level security;
alter table public.substations enable row level security;
alter table public.feeders enable row level security;
alter table public.transformers enable row level security;
alter table public.tickets enable row level security;
alter table public.ticket_attachments enable row level security;
alter table public.ticket_status_history enable row level security;
alter table public.technician_updates enable row level security;
alter table public.materials enable row level security;
alter table public.ticket_materials enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;
alter table public.workspace_settings enable row level security;
alter table public.access_requests enable row level security;

create policy "Profiles readable by self and workspace staff" on public.profiles for select to authenticated
using (id = auth.uid() or public.current_app_role() = 'administrator');
create policy "Users update own profile" on public.profiles for update to authenticated
using (id = auth.uid() or public.current_app_role() = 'administrator')
with check (id = auth.uid() or public.current_app_role() = 'administrator');
create policy "Roles visible to authenticated" on public.roles for select to authenticated using (true);

create policy "Authenticated read service reference data" on public.service_areas for select to authenticated using (true);
create policy "Staff manage service areas" on public.service_areas for all to authenticated
using (public.is_supervisor_or_admin()) with check (public.is_supervisor_or_admin());
create policy "Authenticated read teams" on public.teams for select to authenticated using (true);
create policy "Staff manage teams" on public.teams for all to authenticated
using (public.is_supervisor_or_admin()) with check (public.is_supervisor_or_admin());
create policy "Staff read technician directory" on public.technicians for select to authenticated
using (public.is_supervisor_or_admin() or user_id = auth.uid());
create policy "Staff manage technicians" on public.technicians for all to authenticated
using (public.is_supervisor_or_admin()) with check (public.is_supervisor_or_admin());
create policy "Authenticated read categories" on public.fault_categories for select to authenticated using (true);
create policy "Staff manage categories" on public.fault_categories for all to authenticated
using (public.is_supervisor_or_admin()) with check (public.is_supervisor_or_admin());
create policy "Authenticated read subcategories" on public.fault_subcategories for select to authenticated using (true);
create policy "Staff manage subcategories" on public.fault_subcategories for all to authenticated
using (public.is_supervisor_or_admin()) with check (public.is_supervisor_or_admin());
create policy "Authenticated read substations" on public.substations for select to authenticated using (true);
create policy "Staff manage substations" on public.substations for all to authenticated
using (public.is_supervisor_or_admin()) with check (public.is_supervisor_or_admin());
create policy "Authenticated read feeders" on public.feeders for select to authenticated using (true);
create policy "Staff manage feeders" on public.feeders for all to authenticated
using (public.is_supervisor_or_admin()) with check (public.is_supervisor_or_admin());
create policy "Authenticated read transformers" on public.transformers for select to authenticated using (true);
create policy "Staff manage transformers" on public.transformers for all to authenticated
using (public.is_supervisor_or_admin()) with check (public.is_supervisor_or_admin());

create policy "Users see appropriate tickets" on public.tickets for select to authenticated
using (
  reporter_id = auth.uid()
  or public.is_supervisor_or_admin()
  or (public.current_app_role() = 'technician' and assigned_technician_id in
    (select id from public.technicians where user_id = auth.uid()))
);
create policy "Authenticated users report tickets" on public.tickets for insert to authenticated
with check (reporter_id = auth.uid() or public.is_supervisor_or_admin());
create policy "Supervisors manage tickets" on public.tickets for update to authenticated
using (public.is_supervisor_or_admin())
with check (public.is_supervisor_or_admin());
create policy "Assigned technicians update their tickets" on public.tickets for update to authenticated
using (public.current_app_role() = 'technician' and assigned_technician_id in
  (select id from public.technicians where user_id = auth.uid()))
with check (public.current_app_role() = 'technician' and assigned_technician_id in
  (select id from public.technicians where user_id = auth.uid()));
create policy "Ticket history visible to ticket viewers" on public.ticket_status_history for select to authenticated
using (exists (select 1 from public.tickets t where t.id = ticket_id));
create policy "Staff add ticket updates" on public.technician_updates for insert to authenticated
with check (public.is_supervisor_or_admin() or technician_id in
  (select id from public.technicians where user_id = auth.uid()));
create policy "Ticket updates visible to ticket viewers" on public.technician_updates for select to authenticated
using (exists (select 1 from public.tickets t where t.id = ticket_id));
create policy "Ticket attachments visible to ticket viewers" on public.ticket_attachments for select to authenticated
using (exists (select 1 from public.tickets t where t.id = ticket_id));
create policy "Ticket viewers add attachments" on public.ticket_attachments for insert to authenticated
with check (uploaded_by = auth.uid() and exists (select 1 from public.tickets t where t.id = ticket_id));
create policy "Authenticated read materials" on public.materials for select to authenticated using (true);
create policy "Staff manage materials" on public.materials for all to authenticated
using (public.is_supervisor_or_admin()) with check (public.is_supervisor_or_admin());
create policy "Ticket viewers read used materials" on public.ticket_materials for select to authenticated
using (exists (select 1 from public.tickets t where t.id = ticket_id));
create policy "Staff manage used materials" on public.ticket_materials for all to authenticated
using (public.is_supervisor_or_admin()) with check (public.is_supervisor_or_admin());
create policy "Users read own notifications" on public.notifications for select to authenticated
using (user_id = auth.uid() or (user_id is null and public.is_supervisor_or_admin()));
create policy "Users update own notifications" on public.notifications for update to authenticated
using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Administrators read audit logs" on public.audit_logs for select to authenticated
using (public.current_app_role() = 'administrator');
create policy "Administrators manage workspace settings" on public.workspace_settings for all to authenticated
using (public.current_app_role() = 'administrator')
with check (public.current_app_role() = 'administrator');
create policy "Anyone can request staff access" on public.access_requests for insert to anon, authenticated
with check (status = 'pending' and reviewed_at is null and reviewed_by is null);
create policy "Administrators review access requests" on public.access_requests for select to authenticated
using (public.current_app_role() = 'administrator');
create policy "Administrators update access requests" on public.access_requests for update to authenticated
using (public.current_app_role() = 'administrator')
with check (public.current_app_role() = 'administrator' and status in ('pending', 'approved', 'rejected'));
grant insert on public.access_requests to anon, authenticated;
grant select, update on public.access_requests to authenticated;

create or replace function public.audit_access_request_review()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status is distinct from old.status then
    new.reviewed_at := now();
    new.reviewed_by := auth.uid();
    insert into public.audit_logs (actor_id, entity_type, entity_id, action, details)
    values (auth.uid(), 'access_request', new.id, 'request_status_changed',
      jsonb_build_object('from', old.status, 'to', new.status));
  end if;
  return new;
end;
$$;
create trigger access_requests_audit_review before update on public.access_requests
for each row execute function public.audit_access_request_review();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ticket-attachments', 'ticket-attachments', false, 20971520,
  array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime'])
on conflict (id) do nothing;
create policy "Ticket viewers read private attachments" on storage.objects for select to authenticated
using (bucket_id = 'ticket-attachments' and exists (
  select 1 from public.ticket_attachments a join public.tickets t on t.id = a.ticket_id
  where a.storage_path = name and (t.reporter_id = auth.uid() or public.is_supervisor_or_admin()
    or t.assigned_technician_id in (select id from public.technicians where user_id = auth.uid()))
));
create policy "Authenticated users upload to own attachment folder" on storage.objects for insert to authenticated
with check (bucket_id = 'ticket-attachments' and (storage.foldername(name))[1] = auth.uid()::text);

insert into public.fault_categories (name) values
  ('Substation Fault'), ('LV Fault'), ('HT Fault'), ('Damaged Transformer'), ('Power Outage'),
  ('Broken/Damaged Pole'), ('Damaged Cable'), ('Streetlight Fault'),
  ('Meter/Service Connection Fault'), ('Other')
on conflict (name) do nothing;

insert into public.workspace_settings (key, value) values
  ('organization_name', '"Gridguard Utility"'::jsonb),
  ('support_email', '"support@gridguard.example"'::jsonb),
  ('service_region', '"Greater Accra"'::jsonb),
  ('safety_warning_enabled', 'true'::jsonb),
  ('critical_escalation_enabled', 'true'::jsonb),
  ('email_notifications_enabled', 'false'::jsonb),
  ('in_app_notifications_enabled', 'true'::jsonb)
on conflict (key) do nothing;

insert into public.service_areas (name) values
  ('Accra Central'), ('Accra East'), ('Accra North'), ('Accra West'), ('Tema West')
on conflict (name) do nothing;

insert into public.teams (name, service_area_id)
select area.name || ' Field Team', area.id from public.service_areas area
on conflict (name) do nothing;

insert into public.substations (name, service_area_id, address, latitude, longitude)
select data.name, area.id, data.address, data.lat, data.lon
from (values
  ('Adabraka Substation', 'Accra Central', 'Adabraka, Accra', 5.558, -0.205),
  ('Osu Substation', 'Accra Central', 'Osu, Accra', 5.556, -0.182),
  ('Achimota Substation', 'Accra North', 'Achimota, Accra', 5.626, -0.231),
  ('Dansoman Substation', 'Accra West', 'Dansoman, Accra', 5.536, -0.267),
  ('Tema West Substation', 'Tema West', 'Tema, Greater Accra', 5.670, -0.017)
) as data(name, area_name, address, lat, lon)
join public.service_areas area on area.name = data.area_name
on conflict (name) do nothing;

insert into public.feeders (substation_id, name)
select s.id, f.name from public.substations s
cross join (values ('Feeder A'), ('Feeder B')) as f(name)
on conflict (substation_id, name) do nothing;

insert into public.transformers (asset_code, service_area_id, substation_id, feeder_id, location, rating, pole_platform_info, latitude, longitude, condition)
select data.asset_code, area.id, s.id, f.id, data.location, data.rating, data.platform, data.lat, data.lon, data.condition
from (values
  ('TR-AC-042', 'Accra Central', 'Adabraka Substation', 'Adabraka Market', '500 kVA', 'Ground kiosk', 5.558, -0.205, 'Fire reported'),
  ('TR-AC-019', 'Accra West', 'Dansoman Substation', 'Kaneshie Market', '315 kVA', 'Concrete platform', 5.568, -0.235, 'Oil leakage'),
  ('TR-TE-108', 'Tema West', 'Tema West Substation', 'Tema Community 1', '800 kVA', 'Ground kiosk', 5.670, -0.017, 'Operational'),
  ('TR-AC-057', 'Accra Central', 'Osu Substation', 'Osu Oxford Street', '500 kVA', 'Pole mounted', 5.556, -0.182, 'Operational'),
  ('TR-AC-023', 'Accra North', 'Achimota Substation', 'Madina Zongo Junction', '250 kVA', 'Pole mounted', 5.677, -0.165, 'Operational'),
  ('TR-TE-044', 'Tema West', 'Tema West Substation', 'Teshie First Junction', '315 kVA', 'Concrete platform', 5.584, -0.107, 'Inspection due'),
  ('TR-AC-091', 'Accra West', 'Dansoman Substation', 'Dansoman Estate Zone 2', '500 kVA', 'Ground kiosk', 5.536, -0.267, 'Operational'),
  ('TR-AC-033', 'Accra North', 'Achimota Substation', 'Achimota Mile 7', '250 kVA', 'Pole mounted', 5.626, -0.231, 'Operational'),
  ('TR-TE-071', 'Accra East', 'Osu Substation', 'Spintex Baatsona', '800 kVA', 'Ground kiosk', 5.624, -0.094, 'Operational'),
  ('TR-AC-062', 'Accra Central', 'Adabraka Substation', 'Labone Crescent', '315 kVA', 'Pole mounted', 5.565, -0.166, 'Operational')
) as data(asset_code, area_name, substation_name, location, rating, platform, lat, lon, condition)
join public.service_areas area on area.name = data.area_name
join public.substations s on s.name = data.substation_name
left join lateral (select feeder.id from public.feeders feeder where feeder.substation_id = s.id order by feeder.name limit 1) f on true
on conflict (asset_code) do nothing;

insert into public.technicians (full_name, email, phone, team_id)
select data.full_name, data.email, data.phone, team.id
from (values
  ('Michael Chen', 'michael.chen@example.utility', '+233200000101', 'Accra East Field Team'),
  ('James Okafor', 'james.okafor@example.utility', '+233200000102', 'Accra Central Field Team'),
  ('Aisha Bello', 'aisha.bello@example.utility', '+233200000103', 'Accra Central Field Team'),
  ('Daniel Mensah', 'daniel.mensah@example.utility', '+233200000104', 'Accra West Field Team'),
  ('Grace Nwosu', 'grace.nwosu@example.utility', '+233200000105', 'Accra North Field Team'),
  ('Peter Mwangi', 'peter.mwangi@example.utility', '+233200000106', 'Tema West Field Team'),
  ('Samuel Adeyemi', 'samuel.adeyemi@example.utility', '+233200000107', 'Tema West Field Team'),
  ('Fatima Yusuf', 'fatima.yusuf@example.utility', '+233200000108', 'Accra North Field Team'),
  ('Joseph Kamau', 'joseph.kamau@example.utility', '+233200000109', 'Accra West Field Team'),
  ('Ruth Eze', 'ruth.eze@example.utility', '+233200000110', 'Accra East Field Team')
) as data(full_name, email, phone, team_name)
join public.teams team on team.name = data.team_name
on conflict (email) do nothing;

insert into public.tickets (
  ticket_code, reporter_name, reporter_phone, category_id, description, priority, status, address,
  latitude, longitude, service_area_id, assigned_technician_id, transformer_id, reported_at, resolved_at
)
select data.ticket_code, data.reporter_name, data.reporter_phone, category.id, data.description,
  data.priority::public.ticket_priority, data.status::public.ticket_status, data.address,
  data.latitude, data.longitude, area.id, technician.id, transformer.id, now() - data.age::interval,
  case when data.status in ('Resolved', 'Verified', 'Closed') then now() - data.age::interval else null end
from (values
  ('FLT-2026-0842', 'Kwame Asante', '+233200000201', 'HT Fault', 'Conductor down across the access road, sparking reported by residents.', 'Critical', 'Assigned', 'Ring Road, East Legon', 5.635, -0.164, 'Accra East', 'Michael Chen', null, '8 minutes'),
  ('FLT-2026-0841', 'Ama Owusu', '+233200000202', 'Damaged Transformer', 'Transformer overheating with visible smoke near the distribution kiosk.', 'Critical', 'In Progress', 'Market Street, Adabraka', 5.558, -0.205, 'Accra Central', 'Aisha Bello', 'TR-AC-042', '24 minutes'),
  ('FLT-2026-0840', 'Kofi Boateng', '+233200000203', 'Power Outage', 'Entire block without power since early morning.', 'High', 'Acknowledged', 'Spintex Road, Baatsona', 5.624, -0.094, 'Tema West', null, null, '38 minutes'),
  ('FLT-2026-0839', 'Efua Sarpong', '+233200000204', 'LV Fault', 'Low hanging cable touching tree branches above walkway.', 'High', 'In Progress', 'Osu Oxford Street', 5.556, -0.182, 'Accra Central', 'James Okafor', null, '1 hour'),
  ('FLT-2026-0838', 'Kojo Asare', '+233200000205', 'Substation Fault', 'Loud bang at the substation followed by partial outage.', 'Critical', 'Assigned', 'Dansoman Estate, Zone 2', 5.536, -0.267, 'Accra West', 'Daniel Mensah', null, '1 hour'),
  ('FLT-2026-0837', 'Abena Frimpong', '+233200000206', 'Broken/Damaged Pole', 'Concrete pole leaning dangerously after vehicle collision.', 'High', 'New', 'Madina Zongo Junction', 5.677, -0.165, 'Accra North', null, null, '2 hours'),
  ('FLT-2026-0836', 'Nana Osei', '+233200000207', 'Streetlight Fault', 'Streetlights not working along the whole block.', 'Low', 'Resolved', 'Cantonments Road', 5.574, -0.176, 'Accra Central', 'Grace Nwosu', null, '3 hours'),
  ('FLT-2026-0835', 'Esi Addo', '+233200000208', 'Damaged Cable', 'Cable insulation damaged and exposed near footpath.', 'Critical', 'In Progress', 'Teshie First Junction', 5.584, -0.107, 'Tema West', 'Peter Mwangi', null, '3 hours'),
  ('FLT-2026-0834', 'Yaw Kusi', '+233200000209', 'Meter/Service Connection Fault', 'Meter sparking when switched on; service disconnected.', 'Medium', 'Acknowledged', 'Achimota Mile 7', 5.626, -0.231, 'Accra North', null, null, '4 hours'),
  ('FLT-2026-0833', 'Adwoa Baah', '+233200000210', 'LV Fault', 'Intermittent power on one phase affecting nearby homes.', 'Medium', 'Assigned', 'Nungua Main Road', 5.593, -0.078, 'Tema West', 'Samuel Adeyemi', null, '5 hours'),
  ('FLT-2026-0832', 'Yaa Mensimah', '+233200000211', 'Power Outage', 'Power outage affecting several homes after heavy rain.', 'High', 'Resolved', 'Haatso Atomic Road', 5.667, -0.198, 'Accra North', 'Fatima Yusuf', null, '1 day'),
  ('FLT-2026-0831', 'Nii Lante', '+233200000212', 'Damaged Transformer', 'Unusual humming noise and oil around transformer base.', 'High', 'Awaiting Materials', 'Kaneshie Market', 5.568, -0.235, 'Accra West', 'Joseph Kamau', 'TR-AC-019', '1 day'),
  ('FLT-2026-0830', 'Mansa Tetteh', '+233200000213', 'Streetlight Fault', 'Two streetlights out beside school entrance.', 'Low', 'Closed', 'Labone Crescent', 5.565, -0.166, 'Accra Central', 'Ruth Eze', null, '1 day'),
  ('FLT-2026-0829', 'Seth Nartey', '+233200000214', 'HT Fault', 'Repeated tripping on overhead line near the junction.', 'High', 'Verified', 'Amasaman Highway', 5.704, -0.300, 'Accra North', 'Michael Chen', null, '1 day'),
  ('FLT-2026-0828', 'Akosua Darko', '+233200000215', 'Substation Fault', 'Feeder breaker tripped; several streets affected.', 'Critical', 'Resolved', 'Tema Community 1', 5.670, -0.017, 'Tema West', 'Aisha Bello', 'TR-TE-108', '2 days'),
  ('FLT-2026-0827', 'Felix Tawia', '+233200000216', 'Broken/Damaged Pole', 'Pole cracked at base, leaning into residential compound.', 'Medium', 'Assigned', 'Dansoman Roundabout', 5.538, -0.265, 'Accra West', 'James Okafor', null, '2 days'),
  ('FLT-2026-0826', 'Nana Agyeman', '+233200000217', 'Damaged Cable', 'Cable insulation stripped by roadside excavation.', 'High', 'In Progress', 'Tudu Bus Terminal', 5.549, -0.202, 'Accra West', 'Daniel Mensah', null, '2 days'),
  ('FLT-2026-0825', 'Mabel Gyan', '+233200000218', 'Meter/Service Connection Fault', 'Service wire disconnected from building.', 'Low', 'Closed', 'Kwabenya Junction', 5.702, -0.224, 'Accra North', 'Grace Nwosu', null, '3 days'),
  ('FLT-2026-0824', 'Richmond Ofori', '+233200000219', 'Power Outage', 'Localized outage impacting three apartments.', 'Medium', 'Resolved', 'Airport Residential Area', 5.608, -0.175, 'Accra East', 'Peter Mwangi', null, '3 days'),
  ('FLT-2026-0823', 'Priscilla Awuah', '+233200000220', 'LV Fault', 'Voltage fluctuations and flickering lights on the street.', 'Medium', 'Acknowledged', 'East Legon Hills', 5.667, -0.113, 'Accra East', null, null, '4 days')
) as data(ticket_code, reporter_name, reporter_phone, category_name, description, priority, status, address, latitude, longitude, area_name, technician_name, transformer_code, age)
join public.fault_categories category on category.name = data.category_name
join public.service_areas area on area.name = data.area_name
left join public.technicians technician on technician.full_name = data.technician_name
left join public.transformers transformer on transformer.asset_code = data.transformer_code
on conflict (ticket_code) do nothing;
