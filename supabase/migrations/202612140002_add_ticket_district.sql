alter table public.tickets
  add column if not exists district_name text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'tickets_district_name_allowed'
      and conrelid = 'public.tickets'::regclass
  ) then
    alter table public.tickets
      add constraint tickets_district_name_allowed
      check (
        district_name is null
        or district_name in (
          'Regional Office', 'Koforidua', 'Tafo', 'Asesewa', 'Suhum',
          'Nkawkaw', 'Mpraeso', 'Donkorkrom', 'New Abirem', 'Kade',
          'Akwatia', 'Asamakese', 'Akim Oda'
        )
      );
  end if;
end
$$;
