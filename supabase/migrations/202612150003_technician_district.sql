alter table public.technicians
  add column if not exists district_name text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'technicians_district_name_allowed'
      and conrelid = 'public.technicians'::regclass
  ) then
    alter table public.technicians
      add constraint technicians_district_name_allowed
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

update public.technicians technician
set district_name = profile.district_name
from public.profiles profile
where technician.user_id = profile.id
  and technician.district_name is null
  and profile.district_name in (
    'Regional Office', 'Koforidua', 'Tafo', 'Asesewa', 'Suhum',
    'Nkawkaw', 'Mpraeso', 'Donkorkrom', 'New Abirem', 'Kade',
    'Akwatia', 'Asamakese', 'Akim Oda'
  );
