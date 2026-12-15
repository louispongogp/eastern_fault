update public.roles
set description = 'View assigned faults and own reports on the live map, report new faults, resolve assigned jobs, and close verified faults they can access.'
where name = 'technician';

update public.roles
set description = 'Submit and track own reports, and close them after verification.'
where name = 'customer';

drop policy if exists "Ticket reporters close verified tickets" on public.tickets;
create policy "Ticket reporters close verified tickets" on public.tickets for update to authenticated
using (
  reporter_id = auth.uid()
  and status = 'Verified'
  and archived_at is null
)
with check (
  reporter_id = auth.uid()
  and status = 'Closed'
  and archived_at is null
);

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
    if new.status = 'Reopened' and public.current_app_role() not in ('supervisor', 'administrator') then
      raise exception 'Only a supervisor may reopen a closed ticket';
    end if;
  end if;

  if public.current_app_role() = 'customer'
    and old.status = 'Verified'
    and new.status = 'Closed'
    and (
      (to_jsonb(new) - 'status' - 'updated_at' - 'closed_at')
        is distinct from (to_jsonb(old) - 'status' - 'updated_at' - 'closed_at')
      or new.closed_at is distinct from coalesce(old.closed_at, now())
    ) then
    raise exception 'Customers may only close their own verified tickets';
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
    or (
      new.closed_at is distinct from old.closed_at
      and not (
        old.status = 'Verified'
        and new.status = 'Closed'
        and new.closed_at is not distinct from coalesce(old.closed_at, now())
      )
    )
  ) then
    raise exception 'Technicians may only update field notes, resolution, arrival time, and ticket status';
  end if;
  return new;
end;
$$;
