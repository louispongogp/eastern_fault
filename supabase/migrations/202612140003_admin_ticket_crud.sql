alter table public.tickets
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by uuid;

drop policy if exists "Users see appropriate tickets" on public.tickets;
create policy "Users see appropriate tickets" on public.tickets for select to authenticated
using (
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
);

create or replace function public.guard_ticket_archive_changes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.archived_at is distinct from old.archived_at
    or new.archived_by is distinct from old.archived_by then
    if public.current_app_role() is distinct from 'administrator'::public.app_role then
      raise exception 'Only administrators may archive or restore tickets';
    end if;
    if new.archived_at is null and new.archived_by is not null then
      raise exception 'Restored tickets cannot retain an archive actor';
    end if;
    if new.archived_at is not null and new.archived_by is distinct from auth.uid() then
      raise exception 'The archive actor must be the current administrator';
    end if;

    insert into public.audit_logs (actor_id, entity_type, entity_id, action, details)
    values (
      auth.uid(),
      'ticket',
      new.id,
      case when new.archived_at is null then 'ticket_restored' else 'ticket_archived' end,
      jsonb_build_object('ticket_code', new.ticket_code)
    );
  end if;
  return new;
end;
$$;

drop trigger if exists tickets_archive_guard on public.tickets;
create trigger tickets_archive_guard
before update on public.tickets
for each row execute function public.guard_ticket_archive_changes();
