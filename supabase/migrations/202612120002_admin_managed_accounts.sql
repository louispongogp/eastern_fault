alter table public.profiles
  add column if not exists staff_id text,
  add column if not exists district_name text,
  add column if not exists designation text,
  add column if not exists must_complete_registration boolean not null default false;

alter table public.access_requests
  add column if not exists created_user_id uuid references auth.users(id) on delete set null;

create unique index if not exists access_requests_one_user_idx
  on public.access_requests(created_user_id)
  where created_user_id is not null;

drop policy if exists "Anyone can request staff access" on public.access_requests;
create policy "Anyone can request staff access" on public.access_requests for insert to anon, authenticated
with check (
  status = 'pending'
  and reviewed_at is null
  and reviewed_by is null
  and created_user_id is null
);

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (
    id, full_name, email, phone, staff_id, district_name, designation,
    role_id, must_complete_registration
  )
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.email, ''),
    new.raw_user_meta_data ->> 'phone',
    new.raw_user_meta_data ->> 'staff_id',
    new.raw_user_meta_data ->> 'district_name',
    new.raw_user_meta_data ->> 'designation',
    (select id from public.roles where name = 'customer'),
    coalesce(new.raw_user_meta_data ->> 'must_complete_registration' = 'true', false)
  );
  return new;
end;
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
  if new.must_complete_registration is distinct from old.must_complete_registration
    and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the account provisioning service may change registration status';
  end if;
  if new.role_id is distinct from old.role_id then
    if auth.uid() is not null then
      insert into public.audit_logs (actor_id, entity_type, entity_id, action, details)
      values (auth.uid(), 'profile', new.id, 'user_role_changed',
        jsonb_build_object('from', old.role_id, 'to', new.role_id));
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.audit_access_request_review()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status is distinct from old.status then
    if auth.uid() is not null then
      new.reviewed_by := auth.uid();
    end if;
    new.reviewed_at := now();
    insert into public.audit_logs (actor_id, entity_type, entity_id, action, details)
    values (coalesce(auth.uid(), new.reviewed_by), 'access_request', new.id, 'request_status_changed',
      jsonb_build_object('from', old.status, 'to', new.status, 'created_user_id', new.created_user_id));
  end if;
  return new;
end;
$$;
