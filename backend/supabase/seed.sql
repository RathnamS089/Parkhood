-- ParkFee demo data. Safe to run more than once.
--
-- Creates two demo hosts and one demo driver (no passwords, so nobody can sign
-- in as them) and ten clearly labelled DEMO listings across JP Nagar,
-- Jayanagar, BTM Layout, Koramangala and HSR Layout. Every listing has
-- is_demo = true, "Demo" in its title and a description saying it is not a
-- real space, and the UI shows a Demo badge on it.
--
-- Run: Supabase dashboard → SQL editor → paste and run, or
--      psql "$DATABASE_URL" -f supabase/seed.sql
-- Remove: delete from public.properties where is_demo; then delete the three
--         users with ids starting 00000000-0000-4000-8000-0000000000d.

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-0000000000d1', 'authenticated', 'authenticated',
   'demo-host-1@example.com', '', now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Demo Host One"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-0000000000d2', 'authenticated', 'authenticated',
   'demo-host-2@example.com', '', now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Demo Host Two"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-0000000000d3', 'authenticated', 'authenticated',
   'demo-driver@example.com', '', now(), '{"provider":"email","providers":["email"]}', '{"full_name":"Demo Driver"}', now(), now())
on conflict (id) do nothing;

insert into public.user_roles (user_id, role) values
  ('00000000-0000-4000-8000-0000000000d1', 'host'),
  ('00000000-0000-4000-8000-0000000000d2', 'host')
on conflict do nothing;
insert into public.hosts (user_id, verification_status) values
  ('00000000-0000-4000-8000-0000000000d1', 'approved'),
  ('00000000-0000-4000-8000-0000000000d2', 'approved')
on conflict do nothing;

create or replace function pg_temp.demo_listing(
  p_id uuid, p_host uuid, p_title text, p_locality text, p_pincode text, p_lat float8, p_lng float8,
  p_type public.property_type, p_hourly int, p_covered boolean, p_classes public.vehicle_class[],
  p_len int, p_wid int, p_start time, p_end time, p_days int[], p_access public.access_method,
  p_fac text[]
) returns void language plpgsql as $$
begin
  if exists (select 1 from public.properties where id = p_id) then return; end if;
  insert into public.properties (id, host_id, title, description, property_type, locality, status, access_method,
    instant_book, cancellation_policy, house_rules, is_demo, declared_owner_or_permitted, declared_accurate,
    declared_not_public_land, verified_at, published_at)
  values (p_id, p_host, 'Demo · ' || p_title,
    'DEMO LISTING for trying out ParkFee. This is not a real parking space and cannot be used. ' ||
    'It shows how a ' || lower(replace(p_type::text, '_', ' ')) || ' listing in ' || p_locality || ' looks to drivers.',
    p_type, p_locality, 'published', p_access, true, 'moderate',
    'Switch off the engine. Do not block the neighbour''s gate.', true, true, true, true, now(), now());
  insert into public.property_private (property_id, address_line, landmark, pincode, location, entry_instructions)
  values (p_id, 'Demo address, ' || p_locality || ', Bengaluru', 'Demo landmark', p_pincode,
          extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography,
          'Demo listing: there is no real gate or space here.');
  insert into public.parking_spaces (property_id, label, length_cm, width_cm, entrance_width_cm, supported_classes, covered)
  values (p_id, 'Space 1', p_len, p_wid, p_wid + 40, p_classes, p_covered);
  insert into public.property_facilities (property_id, cctv, security_guard, lighting, ev_charging, weather_protection, independent_access, gated)
  values (p_id, 'cctv' = any(p_fac), 'security_guard' = any(p_fac), 'lighting' = any(p_fac), 'ev_charging' = any(p_fac),
          p_covered, 'independent_access' = any(p_fac), 'gated' = any(p_fac));
  insert into public.property_pricing (property_id, hourly_paise, daily_paise, monthly_paise)
  values (p_id, p_hourly, p_hourly * 8, p_hourly * 8 * 22);
  insert into public.availability_schedules (property_id, weekday, start_time, end_time)
  select p_id, d, p_start, p_end from unnest(p_days) d;
end $$;

do $$
declare
  h1 uuid := '00000000-0000-4000-8000-0000000000d1';
  h2 uuid := '00000000-0000-4000-8000-0000000000d2';
  wk int[] := '{1,2,3,4,5}';
  all7 int[] := '{0,1,2,3,4,5,6}';
begin
  perform pg_temp.demo_listing('00000000-0000-4000-8000-00000000de01', h1, 'Covered driveway near Sindhoor Hall', 'JP Nagar 6th Phase', '560078',
    12.9063, 77.5857, 'independent_house', 4000, true, '{hatchback,sedan}', 480, 240, '09:00', '19:00', wk, 'host_assisted', '{lighting,gated}');
  perform pg_temp.demo_listing('00000000-0000-4000-8000-00000000de02', h1, 'Night parking by the metro', 'JP Nagar 7th Phase', '560078',
    12.8948, 77.5830, 'apartment', 3000, false, '{two_wheeler,hatchback}', 420, 220, '20:00', '08:00', all7, 'security_assisted', '{cctv,security_guard,lighting}');
  perform pg_temp.demo_listing('00000000-0000-4000-8000-00000000de03', h1, 'Wide gate, fits SUVs', 'Jayanagar 4th Block', '560011',
    12.9250, 77.5938, 'independent_house', 5000, false, '{hatchback,sedan,suv}', 520, 260, '08:00', '20:00', all7, 'host_assisted', '{lighting}');
  perform pg_temp.demo_listing('00000000-0000-4000-8000-00000000de04', h2, 'Basement bay near the shopping complex', 'Jayanagar 9th Block', '560069',
    12.9300, 77.5830, 'commercial', 6000, true, '{hatchback,sedan,suv,muv}', 500, 250, '00:00', '24:00', all7, 'security_assisted', '{cctv,security_guard,lighting,gated}');
  perform pg_temp.demo_listing('00000000-0000-4000-8000-00000000de05', h2, 'Office-hours spot off the Ring Road', 'BTM Layout 2nd Stage', '560076',
    12.9166, 77.6101, 'independent_house', 3500, false, '{two_wheeler,hatchback,sedan}', 450, 230, '09:00', '18:00', wk, 'open_access', '{independent_access}');
  perform pg_temp.demo_listing('00000000-0000-4000-8000-00000000de06', h2, 'Bike parking under the stairs', 'BTM Layout 1st Stage', '560029',
    12.9130, 77.6050, 'apartment', 1500, true, '{two_wheeler}', 220, 100, '07:00', '22:00', all7, 'open_access', '{lighting}');
  perform pg_temp.demo_listing('00000000-0000-4000-8000-00000000de07', h1, 'EV charging bay near Forum', 'Koramangala 6th Block', '560095',
    12.9352, 77.6245, 'villa', 8000, true, '{hatchback,sedan,suv}', 500, 250, '08:00', '23:00', all7, 'security_assisted', '{cctv,security_guard,ev_charging,lighting,gated}');
  perform pg_temp.demo_listing('00000000-0000-4000-8000-00000000de08', h2, 'Weekday driveway, 5 min to Sony Signal', 'Koramangala 1st Block', '560034',
    12.9279, 77.6271, 'independent_house', 5500, false, '{hatchback,sedan}', 470, 235, '09:30', '19:30', wk, 'host_assisted', '{lighting}');
  perform pg_temp.demo_listing('00000000-0000-4000-8000-00000000de09', h1, 'Gated villa parking near 27th Main', 'HSR Layout Sector 2', '560102',
    12.9116, 77.6474, 'villa', 4500, true, '{hatchback,sedan,suv}', 510, 250, '00:00', '24:00', '{0,6}', 'security_assisted', '{cctv,security_guard,gated,lighting}');
  perform pg_temp.demo_listing('00000000-0000-4000-8000-00000000de10', h2, 'Open spot near Agara Lake', 'HSR Layout Sector 6', '560102',
    12.9081, 77.6389, 'independent_house', 3000, false, '{two_wheeler,hatchback,sedan}', 460, 230, '06:00', '22:00', all7, 'open_access', '{independent_access}');
end $$;
