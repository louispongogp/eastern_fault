alter table public.profiles
  add column if not exists is_active boolean not null default true;

create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.is_active
  )
$$;

create or replace function public.current_app_role()
returns public.app_role
language sql
stable
security definer
set search_path = public
as $$
  select r.name
  from public.profiles p
  join public.roles r on r.id = p.role_id
  where p.id = auth.uid()
    and p.is_active
$$;

create or replace function public.guard_profile_role_changes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role_id is distinct from old.role_id
    and public.current_app_role() is distinct from 'administrator'::public.app_role
    and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only administrators may change user roles';
  end if;
  if new.is_active is distinct from old.is_active
    and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the account management service may change account status';
  end if;
  if new.must_complete_registration is distinct from old.must_complete_registration
    and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the account provisioning service may change registration status';
  end if;
  if new.role_id is distinct from old.role_id and auth.uid() is not null then
    insert into public.audit_logs (actor_id, entity_type, entity_id, action, details)
    values (auth.uid(), 'profile', new.id, 'user_role_changed',
      jsonb_build_object('from', old.role_id, 'to', new.role_id));
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.guard_technician_activation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.is_active is distinct from old.is_active
    and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the account management service may change technician status';
  end if;
  return new;
end;
$$;

drop trigger if exists technicians_guard_activation on public.technicians;
create trigger technicians_guard_activation
before update on public.technicians
for each row execute function public.guard_technician_activation();

create or replace function public.guard_active_technician_assignment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.assigned_technician_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.assigned_technician_id is not distinct from old.assigned_technician_id then
    return new;
  end if;
  if not exists (
    select 1
    from public.technicians t
    where t.id = new.assigned_technician_id
      and t.is_active
  ) then
    raise exception 'Tickets may only be assigned to active technicians';
  end if;
  return new;
end;
$$;

drop trigger if exists tickets_active_technician_assignment on public.tickets;
create trigger tickets_active_technician_assignment
before insert or update of assigned_technician_id on public.tickets
for each row execute function public.guard_active_technician_assignment();

drop policy if exists "Profiles readable by self and workspace staff" on public.profiles;
create policy "Profiles readable by self and workspace staff" on public.profiles for select to authenticated
using (id = auth.uid() or (public.is_active_user() and public.current_app_role() = 'administrator'));

drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile" on public.profiles for update to authenticated
using (public.is_active_user() and (id = auth.uid() or public.current_app_role() = 'administrator'))
with check (public.is_active_user() and (id = auth.uid() or public.current_app_role() = 'administrator'));

drop policy if exists "Users see appropriate tickets" on public.tickets;
create policy "Users see appropriate tickets" on public.tickets for select to authenticated
using (
  public.is_active_user()
  and (
    (
      archived_at is null
      and (
        reporter_id = auth.uid()
        or public.is_supervisor_or_admin()
        or (
          public.current_app_role() = 'technician'
          and assigned_technician_id in (
            select id from public.technicians where user_id = auth.uid()
          )
        )
      )
    )
    or public.current_app_role() = 'administrator'
  )
);

drop policy if exists "Authenticated users report tickets" on public.tickets;
create policy "Authenticated users report tickets" on public.tickets for insert to authenticated
with check (public.is_active_user() and (reporter_id = auth.uid() or public.is_supervisor_or_admin()));

drop policy if exists "Supervisors manage tickets" on public.tickets;
create policy "Supervisors manage tickets" on public.tickets for update to authenticated
using (public.is_active_user() and public.is_supervisor_or_admin())
with check (public.is_active_user() and public.is_supervisor_or_admin());

drop policy if exists "Assigned technicians update their tickets" on public.tickets;
create policy "Assigned technicians update their tickets" on public.tickets for update to authenticated
using (
  public.is_active_user()
  and public.current_app_role() = 'technician'
  and assigned_technician_id in (select id from public.technicians where user_id = auth.uid())
)
with check (
  public.is_active_user()
  and public.current_app_role() = 'technician'
  and assigned_technician_id in (select id from public.technicians where user_id = auth.uid())
);

drop policy if exists "Ticket reporters close verified tickets" on public.tickets;
create policy "Ticket reporters close verified tickets" on public.tickets for update to authenticated
using (
  public.is_active_user()
  and reporter_id = auth.uid()
  and status = 'Verified'
  and archived_at is null
)
with check (
  public.is_active_user()
  and reporter_id = auth.uid()
  and status = 'Closed'
  and archived_at is null
);

drop policy if exists "Ticket attachments visible to ticket viewers" on public.ticket_attachments;
create policy "Ticket attachments visible to ticket viewers" on public.ticket_attachments for select to authenticated
using (public.is_active_user() and exists (select 1 from public.tickets t where t.id = ticket_id));

drop policy if exists "Ticket viewers add attachments" on public.ticket_attachments;
create policy "Ticket viewers add attachments" on public.ticket_attachments for insert to authenticated
with check (
  public.is_active_user()
  and uploaded_by = auth.uid()
  and exists (select 1 from public.tickets t where t.id = ticket_id)
);

drop policy if exists "Users read own notifications" on public.notifications;
create policy "Users read own notifications" on public.notifications for select to authenticated
using (public.is_active_user() and (user_id = auth.uid() or (user_id is null and public.is_supervisor_or_admin())));

drop policy if exists "Users update own notifications" on public.notifications;
create policy "Users update own notifications" on public.notifications for update to authenticated
using (public.is_active_user() and user_id = auth.uid())
with check (public.is_active_user() and user_id = auth.uid());

drop policy if exists "Ticket viewers read private attachments" on storage.objects;
create policy "Ticket viewers read private attachments" on storage.objects for select to authenticated
using (
  bucket_id = 'ticket-attachments'
  and public.is_active_user()
  and exists (
    select 1 from public.ticket_attachments a
    join public.tickets t on t.id = a.ticket_id
    where a.storage_path = name
      and (
        t.reporter_id = auth.uid()
        or public.is_supervisor_or_admin()
        or t.assigned_technician_id in (select id from public.technicians where user_id = auth.uid())
      )
  )
);

drop policy if exists "Authenticated users upload to own attachment folder" on storage.objects;
create policy "Authenticated users upload to own attachment folder" on storage.objects for insert to authenticated
with check (
  bucket_id = 'ticket-attachments'
  and public.is_active_user()
  and (storage.foldername(name))[1] = auth.uid()::text
);

update storage.buckets
set allowed_mime_types = array[
  'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
  'video/mp4', 'video/quicktime', 'video/webm'
]
where id = 'ticket-attachments';
