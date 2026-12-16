-- Which ParkFee migrations has this database had? Read-only: run it in the
-- Supabase SQL editor and it lists every file in backend/supabase/migrations
-- with "yes" or "no", judged by something the file (or its last step) creates.
-- Run the "no" files in order, oldest first. 000008 to 000013 and 000015 to
-- 000019 are safe to re-run; 000001 to 000007 and 000014 are not. Later files
-- replace some functions of earlier ones, so if you re-run an older file, run
-- every later file again after it.
select m.file,
       case when m.present then 'yes' else 'no' end as applied
  from (values
    ('20261208000001_foundation.sql',       to_regclass('public.profiles') is not null),
    ('20261208000002_marketplace.sql',      to_regclass('public.properties') is not null),
    ('20261208000003_bookings_payments.sql', to_regclass('public.bookings') is not null),
    ('20261208000004_trust_ops.sql',        to_regclass('public.reviews') is not null),
    ('20261208000005_rls.sql',              exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'profiles' and policyname = 'profiles_self_select')),
    ('20261208000006_storage.sql',          exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'own folder upload')),
    ('20261208000007_listings.sql',         exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'property_private' and column_name = 'lat')),
    ('20261208000008_vehicle_details.sql',  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'vehicles' and column_name = 'colour')),
    ('20261208000009_search.sql',           exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'listing_availability')),
    -- 000018 drops 000010's payment functions, so 000018 having run counts too.
    ('20261210000010_payments.sql',         exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname in ('webhook_event_done', 'owner_booking_cash'))),
    ('20261210000011_booking_rush.sql',     exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'rush_sweep_all')),
    ('20261211000012_admin.sql',            exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'admin_dispute_action')),
    ('20261211000013_driver_bookings.sql',  exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'booking_message_owner')),
    ('20261211000014_public_lots.sql',      exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'public_lots_near')),
    ('20261211000015_public_lot_photos.sql', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'public_lots' and column_name = 'photos')),
    ('20261214000016_owner_answer_payouts.sql', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'bookings' and column_name = 'needs_approval')),
    ('20261215000017_owner_workspace.sql',  exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'owner_booking_check_in')),
    ('20261215000018_cash_on_arrival.sql',  exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'owner_booking_cash')),
    ('20261216000019_lot_photo_fallback.sql', exists (select 1 from storage.buckets where id = 'public-lot-photos' and file_size_limit >= 5242880))
  ) as m(file, present)
 order by m.file;
