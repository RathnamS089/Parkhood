-- Vehicle details: make, model, fuel and colour, plus a registration-number
-- format check (standard Indian plates and BH series). Safe to run more than
-- once and on top of a database built by supabase/setup/dev-reset-and-setup.sql.

alter table public.vehicles add column if not exists make text check (char_length(make) <= 40);
alter table public.vehicles add column if not exists model text check (char_length(model) <= 60);
alter table public.vehicles add column if not exists fuel_type text
  check (fuel_type in ('petrol', 'diesel', 'cng', 'electric', 'hybrid'));
alter table public.vehicles add column if not exists colour text check (char_length(colour) <= 30);

-- NOT VALID: checks new and updated rows only, so any test vehicles saved
-- before this change don't block the migration.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'vehicles_registration_format') then
    alter table public.vehicles add constraint vehicles_registration_format
      check (registration_number ~ '^([A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{1,4}|[0-9]{2}BH[0-9]{4}[A-Z]{1,2})$') not valid;
  end if;
end $$;

notify pgrst, 'reload schema';
