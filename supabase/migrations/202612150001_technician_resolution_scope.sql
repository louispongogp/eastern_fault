update public.roles
set description = 'View assigned faults and own reports on the live map, report new faults, and resolve assigned jobs.'
where name = 'technician';

create or replace function public.guard_technician_ticket_verification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status is distinct from old.status
    and new.status = 'Verified'
    and public.current_app_role() = 'technician' then
    raise exception 'Only supervisors and administrators may verify resolved tickets';
  end if;
  return new;
end;
$$;

drop trigger if exists tickets_technician_verification_guard on public.tickets;
create trigger tickets_technician_verification_guard
before update of status on public.tickets
for each row execute function public.guard_technician_ticket_verification();
