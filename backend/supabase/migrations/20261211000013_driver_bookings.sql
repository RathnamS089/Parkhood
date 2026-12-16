-- Driver booking endpoints (shared mode): the database side of
-- POST /driver/bookings and the routes under /driver/bookings/:id.
--
-- * driver_booking_create(): one entry point for a new booking. Instant-book
--   spaces go through booking_hold_create() (000011), so the waiting line and
--   the race-safe claim decide who gets a slot; request-to-book spaces get a
--   pending_approval booking claimed the same way (the bookings_no_overlap
--   exclusion constraint decides any race). A retry with the same
--   Idempotency-Key returns the first booking.
-- * Check-in, check-out (with overstay), extension offers that
--   payment_prepare_order() (000010) charges, reviews, issue reports and
--   messages to the owner.
-- * driver_booking_json() is re-created with the accepted terms version and
--   the overstay charge.
--
-- Every function is called by the server with the service role after it has
-- authenticated the driver (src/lib/bookings), so execute is revoked from
-- anon and authenticated. Safe to re-run: columns and indexes "if not exists",
-- config rows "on conflict do nothing", functions "create or replace".

-- This file builds on 000010 (payments: booking_payment_status() and the
-- first driver_booking_json()) and 000011 (booking rush: booking_hold_create()).
-- Stop here with a clear message when either is missing, instead of failing
-- halfway through with "function ... does not exist".
do $$
declare
  missing text[] := '{}';
begin
  if not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'booking_payment_status') then
    missing := missing || '20261210000010_payments.sql'::text;
  end if;
  if not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'booking_hold_create') then
    missing := missing || '20261210000011_booking_rush.sql'::text;
  end if;
  if cardinality(missing) > 0 then
    raise exception 'Run % first, then run 20261211000013_driver_bookings.sql again.', array_to_string(missing, ' and then ')
      using hint = 'They are in backend/supabase/migrations and are safe to re-run. backend/supabase/scripts/migration-status.sql lists which migrations this database has.';
  end if;
end $$;

alter table public.bookings add column if not exists idempotency_key text
  check (char_length(idempotency_key) between 8 and 100);
alter table public.bookings add column if not exists terms_version text
  check (char_length(terms_version) <= 64);
create unique index if not exists bookings_driver_idempotency
  on public.bookings (driver_id, idempotency_key) where idempotency_key is not null;

alter table public.parking_sessions add column if not exists overstay_paise int not null default 0
  check (overstay_paise >= 0);

insert into public.platform_config (key, value, description) values
  ('check_in_opens_minutes', '30', 'Check-in opens this many minutes before a booking starts'),
  ('no_show_grace_minutes', '10', 'Check-in closes this many minutes after a booking starts (no-show after that)'),
  ('overstay_grace_minutes', '10', 'Minutes after the booked end before overstay is charged'),
  ('overstay_rate_bps', '15000', 'Overstay price per started 30 minutes, in basis points of the hourly rate (15000 = 1.5x)')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- What the server needs to price and check a booking: the listing's rules,
-- pricing and active spaces, and the driver's vehicle when one is given.
-- Never the exact address.
-- ---------------------------------------------------------------------------
create or replace function public.booking_listing_json(p_property uuid, p_driver uuid default null, p_vehicle uuid default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p.id, 'status', p.status, 'host_id', p.host_id, 'instant_book', p.instant_book,
    'buffer_minutes', p.buffer_minutes, 'min_notice_minutes', p.min_notice_minutes,
    'advance_booking_days', p.advance_booking_days, 'house_rules', p.house_rules, 'restrictions', p.restrictions,
    'pricing', (select jsonb_build_object(
        'hourly_paise', pp.hourly_paise, 'daily_paise', pp.daily_paise, 'weekly_paise', pp.weekly_paise,
        'monthly_paise', pp.monthly_paise, 'weekend_hourly_paise', pp.weekend_hourly_paise,
        'long_stay_discount_bps', pp.long_stay_discount_bps,
        'min_duration_minutes', pp.min_duration_minutes, 'max_duration_minutes', pp.max_duration_minutes)
      from public.property_pricing pp where pp.property_id = p.id),
    'spaces', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'label', s.label, 'length_cm', s.length_cm, 'width_cm', s.width_cm,
        'max_height_cm', s.max_height_cm, 'entrance_width_cm', s.entrance_width_cm,
        'supported_classes', s.supported_classes) order by s.label)
      from public.parking_spaces s where s.property_id = p.id and s.is_active), '[]'::jsonb),
    'vehicle', (select jsonb_build_object(
        'id', v.id, 'vehicle_class', v.vehicle_class, 'length_cm', v.length_cm, 'width_cm', v.width_cm, 'height_cm', v.height_cm)
      from public.vehicles v where p_vehicle is not null and v.id = p_vehicle and v.owner_id = p_driver))
  from public.properties p
  where p.id = p_property;
$$;

-- The booking an earlier request with this Idempotency-Key created, if any.
create or replace function public.driver_booking_id_by_key(p_driver uuid, p_key text)
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.bookings where driver_id = p_driver and idempotency_key = p_key;
$$;

-- Why a window can't be had: someone is paying for part of it ("held") or it
-- is booked. Used to explain a "taken" answer.
create or replace function public.booking_blocker(p_property uuid, p_starts timestamptz, p_ends timestamptz)
returns text language sql stable security definer set search_path = public as $$
  select case when exists (
      select 1 from public.bookings b
       where b.property_id = p_property and b.status = 'payment_pending' and b.hold_expires_at > now()
         and tstzrange(b.starts_at, b.blocked_until, '[)') && tstzrange(p_starts, p_ends, '[)'))
    then 'held' else 'booked' end;
$$;

-- ---------------------------------------------------------------------------
-- Create a booking for a driver. p_price comes from the server's quote
-- (src/lib/bookings/pricing.ts): parking_fee_paise, service_fee_paise,
-- tax_paise, total_paise and a breakdown. The commission is added here from
-- platform_config, never taken from the caller.
-- Returns { booking_id, replayed? } or { error, ... }:
--   invalid | not_found | vehicle | closed | notice | too_far | duration
--   queue (+ ticket) | already_holding (+ booking_id) | taken (+ blocker)
-- ---------------------------------------------------------------------------
create or replace function public.driver_booking_create(
  p_driver uuid, p_property uuid, p_vehicle uuid, p_starts timestamptz, p_ends timestamptz,
  p_ticket uuid, p_price jsonb, p_idempotency_key text default null, p_terms_version text default null
) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  prop public.properties;
  pr public.property_pricing;
  v public.vehicles;
  fee int := (p_price ->> 'parking_fee_paise')::int;
  service int := coalesce((p_price ->> 'service_fee_paise')::int, 0);
  tax int := coalesce((p_price ->> 'tax_paise')::int, 0);
  total int := (p_price ->> 'total_paise')::int;
  commission int;
  minutes int;
  r jsonb;
  bid uuid;
  sp record;
begin
  -- A retry with the same key gets the first answer's booking, even when two
  -- arrive at once (the lock makes the second wait for the first).
  if p_idempotency_key is not null then
    perform pg_advisory_xact_lock(hashtextextended('booking-key:' || p_driver::text || ':' || p_idempotency_key, 0));
    select id into bid from public.bookings where driver_id = p_driver and idempotency_key = p_idempotency_key;
    if found then return jsonb_build_object('booking_id', bid, 'replayed', true); end if;
  end if;

  if fee is null or total is null or fee < 0 or service < 0 or tax < 0 or total <> fee + service + tax then
    return jsonb_build_object('error', 'invalid');
  end if;
  select * into prop from public.properties where id = p_property and status = 'published';
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  select * into pr from public.property_pricing where property_id = p_property;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  select * into v from public.vehicles where id = p_vehicle and owner_id = p_driver;
  if not found then return jsonb_build_object('error', 'vehicle'); end if;

  -- Same window rules as src/lib/bookings/rules.ts and search_parking().
  if p_ends <= p_starts or extract(epoch from p_starts)::bigint % 1800 <> 0 or extract(epoch from p_ends)::bigint % 1800 <> 0
     or p_ends - p_starts > interval '24 hours' or p_ends <= now() then
    return jsonb_build_object('error', 'invalid');
  end if;
  if p_starts < now() + make_interval(mins => prop.min_notice_minutes) - interval '1 minute' then
    return jsonb_build_object('error', 'notice');
  end if;
  if p_starts > now() + make_interval(days => prop.advance_booking_days) then
    return jsonb_build_object('error', 'too_far');
  end if;
  minutes := extract(epoch from (p_ends - p_starts))::int / 60;
  if minutes < pr.min_duration_minutes or minutes > pr.max_duration_minutes then
    return jsonb_build_object('error', 'duration');
  end if;
  if not (public.property_open_ranges(p_property, p_starts, p_ends) @> tstzrange(p_starts, p_ends, '[)')) then
    return jsonb_build_object('error', 'closed');
  end if;

  commission := round(fee * public.config_int('commission_bps', 1500) / 10000.0)::int;

  if prop.instant_book then
    -- The rush line's hold: turn check, first free space, 10-minute hold.
    r := public.booking_hold_create(p_driver, p_property, p_vehicle, p_starts, p_ends, p_ticket, jsonb_build_object(
      'parking_fee_paise', fee, 'service_fee_paise', service, 'tax_paise', tax, 'total_paise', total,
      'commission_paise', commission, 'host_payout_paise', fee - commission,
      'breakdown', coalesce(p_price -> 'breakdown', '{}'::jsonb)));
    if r ? 'error' then
      if r ->> 'error' = 'taken' then
        r := r || jsonb_build_object('blocker', public.booking_blocker(p_property, p_starts, p_ends + make_interval(mins => prop.buffer_minutes)));
      end if;
      return r;
    end if;
    bid := (r ->> 'booking_id')::uuid;
  else
    -- Request to book: the owner answers first. First fitting space that is
    -- free; the exclusion constraint decides a race, as in booking_hold_create.
    for sp in
      select s.id from public.parking_spaces s
       where s.property_id = p_property and s.is_active and v.vehicle_class = any (s.supported_classes)
         and (v.length_cm is null or v.length_cm <= s.length_cm) and (v.width_cm is null or v.width_cm <= s.width_cm)
         and (v.height_cm is null or s.max_height_cm is null or v.height_cm <= s.max_height_cm)
         and (v.width_cm is null or s.entrance_width_cm is null or s.entrance_width_cm >= v.width_cm + 20)
       order by s.label
    loop
      begin
        insert into public.bookings (property_id, space_id, host_id, driver_id, vehicle_id, vehicle_snapshot, starts_at, ends_at,
          buffer_minutes, status, hold_expires_at, parking_fee_paise, service_fee_paise, tax_paise, total_paise,
          commission_paise, host_payout_paise, price_breakdown, cancellation_policy, is_demo)
        values (p_property, sp.id, prop.host_id, p_driver, v.id,
          jsonb_build_object('vehicle_class', v.vehicle_class, 'registration_number', v.registration_number, 'make_model', v.make_model),
          p_starts, p_ends, prop.buffer_minutes, 'pending_approval',
          -- When the owner has to answer by.
          least(now() + make_interval(hours => public.config_int('approval_hours', 6)), p_starts),
          fee, service, tax, total, commission, fee - commission,
          coalesce(p_price -> 'breakdown', '{}'::jsonb), prop.cancellation_policy, prop.is_demo)
        returning id into bid;
        exit;
      exception when exclusion_violation then
        continue;
      end;
    end loop;
    if bid is null then
      return jsonb_build_object('error', 'taken',
        'blocker', public.booking_blocker(p_property, p_starts, p_ends + make_interval(mins => prop.buffer_minutes)));
    end if;
    insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
    values (prop.host_id, 'booking', 'New booking request',
            'A driver asked to park on ' || to_char(p_starts at time zone 'Asia/Kolkata', 'DD Mon, HH12:MI AM') || '. Accept or decline it.',
            '/host/bookings', bid, 'requested:host:' || bid)
    on conflict (dedupe_key) do nothing;
    r := jsonb_build_object('booking_id', bid);
  end if;

  update public.bookings set idempotency_key = p_idempotency_key, terms_version = p_terms_version where id = bid;
  return r;
end $$;

-- ---------------------------------------------------------------------------
-- driver_booking_json() from 000010, plus the terms version the driver
-- accepted and the overstay charge from check-out. Defined before
-- driver_bookings_json() and driver_booking_active_json(), which call it:
-- Postgres checks a SQL function's body when it is created.
-- ---------------------------------------------------------------------------
create or replace function public.driver_booking_json(p_booking uuid, p_driver uuid)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select jsonb_build_object(
    'id', b.id,
    'reference', b.code,
    'db_status', b.status,
    'payment_status', public.booking_payment_status(b.id),
    'parking', jsonb_build_object(
      'id', pr.id, 'title', pr.title, 'approx_area', coalesce(pr.locality, pr.city), 'is_mock', pr.is_demo,
      'approx_location', case when pr.approx_location is null then null else jsonb_build_object(
        'lat', st_y(pr.approx_location::geometry), 'lng', st_x(pr.approx_location::geometry)) end,
      'cover_photo_path', (select storage_path from public.parking_images i where i.property_id = pr.id order by (kind = 'space') desc, sort_order limit 1)),
    'owner', jsonb_build_object('id', b.host_id, 'first_name', split_part(coalesce(hp.full_name, 'Host'), ' ', 1), 'avatar_url', hp.avatar_url),
    'vehicle', jsonb_build_object(
      'id', b.vehicle_id,
      'type', coalesce(b.vehicle_snapshot ->> 'vehicle_class', v.vehicle_class::text),
      'registration_number', coalesce(b.vehicle_snapshot ->> 'registration_number', v.registration_number),
      'make_model', coalesce(b.vehicle_snapshot ->> 'make_model', v.make_model)),
    'starts_at', b.starts_at, 'ends_at', b.ends_at,
    'checked_in_at', s.checked_in_at, 'checked_out_at', s.checked_out_at,
    'hold_expires_at', b.hold_expires_at,
    'parking_fee_paise', b.parking_fee_paise, 'platform_fee_paise', b.service_fee_paise,
    'tax_paise', b.tax_paise, 'total_paise', b.total_paise,
    'refund_paise', (select coalesce(sum(amount_paise), 0) from public.refunds r where r.booking_id = b.id and r.status <> 'failed'),
    'cancellation_policy', b.cancellation_policy,
    'access_method', pr.access_method,
    'access', case when b.status in ('confirmed', 'checked_in', 'active', 'extension_requested', 'overstayed', 'completed', 'disputed') then
      jsonb_build_object(
        'address', pp.address_line || coalesce(', ' || pp.landmark, ''),
        'lat', st_y(pp.location::geometry), 'lng', st_x(pp.location::geometry),
        'instructions', coalesce(pp.entry_instructions, ''),
        'entrance_photo_path', (select storage_path from public.parking_images i where i.property_id = pr.id and kind = 'entrance' order by sort_order limit 1))
      end,
    'extensions', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'previous_ends_at', x.previous_ends_at, 'new_ends_at', x.requested_ends_at,
        'amount_paise', x.extra_total_paise, 'created_at', x.created_at) order by x.created_at)
      from public.booking_extensions x where x.booking_id = b.id and x.status = 'approved'), '[]'::jsonb),
    'reviewed', exists (select 1 from public.reviews rv where rv.booking_id = b.id and rv.direction = 'driver_to_host'),
    'payment', (select jsonb_build_object('provider', pm.provider, 'payment_id', pm.provider_payment_id, 'method', pm.method)
                  from public.payments pm where pm.booking_id = b.id and pm.purpose = 'booking' and pm.status <> 'created'
                 order by (pm.status in ('captured', 'refunded', 'partially_refunded')) desc, pm.created_at desc limit 1),
    'terms_version', b.terms_version,
    'overstay_minutes', coalesce(s.overstay_minutes, 0),
    'overstay_paise', coalesce(s.overstay_paise, 0),
    'created_at', b.created_at)
  from public.bookings b
  join public.properties pr on pr.id = b.property_id
  left join public.property_private pp on pp.property_id = pr.id
  left join public.profiles hp on hp.id = b.host_id
  left join public.vehicles v on v.id = b.vehicle_id
  left join public.parking_sessions s on s.booking_id = b.id
  where b.id = p_booking and b.driver_id = p_driver;
$$;

-- ---------------------------------------------------------------------------
-- The driver's bookings, newest start first, and the one to show on the home
-- screen: the session in progress, else the next confirmed booking.
-- ---------------------------------------------------------------------------
create or replace function public.driver_bookings_json(p_driver uuid, p_limit int default 200)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(public.driver_booking_json(b.id, p_driver) order by b.starts_at desc, b.created_at desc), '[]'::jsonb)
    from (select id, starts_at, created_at from public.bookings
           where driver_id = p_driver
           order by starts_at desc, created_at desc
           limit least(greatest(p_limit, 1), 500)) b;
$$;

create or replace function public.driver_booking_active_json(p_driver uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select public.driver_booking_json(x.id, p_driver)
    from (select id from public.bookings
           where driver_id = p_driver
             and (status in ('checked_in', 'active', 'extension_requested', 'overstayed')
                  or (status = 'confirmed' and ends_at > now()))
           order by (status <> 'confirmed') desc, starts_at
           limit 1) x;
$$;

-- ---------------------------------------------------------------------------
-- Check in: only a confirmed booking, from check_in_opens_minutes before the
-- start until the earlier of the end and the no-show deadline.
-- Returns { booking_id } or { error: method | not_confirmed | too_early | ended | closed }.
-- ---------------------------------------------------------------------------
create or replace function public.booking_check_in(p_booking uuid, p_driver uuid, p_method text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  b public.bookings;
  opens timestamptz;
  deadline timestamptz;
begin
  if p_method is null or p_method not in ('otp', 'qr', 'self') then
    return jsonb_build_object('error', 'method');
  end if;
  select * into b from public.bookings where id = p_booking and driver_id = p_driver for update;
  if not found then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  if b.status <> 'confirmed' then
    return jsonb_build_object('error', 'not_confirmed', 'status', b.status);
  end if;
  opens := b.starts_at - make_interval(mins => public.config_int('check_in_opens_minutes', 30));
  deadline := b.starts_at + make_interval(mins => public.config_int('no_show_grace_minutes', 10));
  if now() < opens then
    return jsonb_build_object('error', 'too_early', 'opens_at', opens);
  end if;
  if now() >= b.ends_at then
    return jsonb_build_object('error', 'ended');
  end if;
  if now() >= deadline then
    return jsonb_build_object('error', 'closed', 'deadline', deadline);
  end if;

  insert into public.parking_sessions (booking_id, check_in_method, checked_in_at)
  values (b.id, case p_method when 'self' then 'self_service' else p_method end, now())
  on conflict (booking_id) do update
    set check_in_method = excluded.check_in_method, checked_in_at = excluded.checked_in_at, updated_at = now();
  update public.bookings set status = 'active' where id = b.id;

  insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
  values (b.host_id, 'booking', 'Driver checked in',
          'Your guest has parked. They are booked until ' || to_char(b.ends_at at time zone 'Asia/Kolkata', 'HH12:MI AM') || '.',
          '/host/bookings', b.id, 'checked-in:host:' || b.id)
  on conflict (dedupe_key) do nothing;
  return jsonb_build_object('booking_id', b.id, 'checked_in_at', now());
end $$;

-- ---------------------------------------------------------------------------
-- Check out. Overstay after the grace period is charged per started 30
-- minutes at overstay_rate_bps of the hourly rate (same rule as
-- overstayCharge() in src/driver/lib/money.ts). The charge is recorded on the
-- session; collecting it is a later step.
-- Returns { booking_id, overstay_minutes, overstay_paise, actual_minutes } or { error: not_active }.
-- ---------------------------------------------------------------------------
create or replace function public.booking_check_out(p_booking uuid, p_driver uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  b public.bookings;
  s public.parking_sessions;
  hourly int;
  over_min int;
  billable int;
  charge int := 0;
begin
  select * into b from public.bookings where id = p_booking and driver_id = p_driver for update;
  if not found then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  if b.status not in ('checked_in', 'active', 'extension_requested', 'overstayed') then
    return jsonb_build_object('error', 'not_active', 'status', b.status);
  end if;
  select * into s from public.parking_sessions where booking_id = b.id;
  select hourly_paise into hourly from public.property_pricing where property_id = b.property_id;

  over_min := greatest(0, floor(extract(epoch from (now() - b.ends_at)) / 60))::int;
  billable := over_min - public.config_int('overstay_grace_minutes', 10);
  if billable > 0 and hourly is not null then
    charge := round(round(hourly * ceil(billable / 30.0) * 30 / 60.0)
                    * public.config_int('overstay_rate_bps', 15000) / 10000.0)::int;
  end if;

  insert into public.parking_sessions (booking_id, checked_out_at, overstay_minutes, overstay_paise)
  values (b.id, now(), over_min, charge)
  on conflict (booking_id) do update
    set checked_out_at = excluded.checked_out_at, overstay_minutes = excluded.overstay_minutes,
        overstay_paise = excluded.overstay_paise, updated_at = now();
  update public.bookings set status = 'completed' where id = b.id;

  insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
  values (b.host_id, 'booking', 'Driver checked out',
          case when charge > 0 then 'Your guest left ' || over_min || ' minutes late. The overstay is on their bill.'
               else 'Your guest has left the space.' end,
          '/host/bookings', b.id, 'checked-out:host:' || b.id)
  on conflict (dedupe_key) do nothing;
  return jsonb_build_object('booking_id', b.id, 'overstay_minutes', over_min, 'overstay_paise', charge,
    'actual_minutes', greatest(1, round(extract(epoch from (now() - coalesce(s.checked_in_at, b.starts_at))) / 60))::int);
end $$;

-- ---------------------------------------------------------------------------
-- Extensions. booking_window_free(): is [p_from, p_to) open at the property
-- and free on the booking's own space (plus its buffer), ignoring the booking
-- itself? Lapsed holds don't count.
-- ---------------------------------------------------------------------------
create or replace function public.booking_window_free(p_booking uuid, p_from timestamptz, p_to timestamptz)
returns boolean language sql stable security definer set search_path = public as $$
  select p_to > p_from
     and public.property_open_ranges(b.property_id, p_from, p_to) @> tstzrange(p_from, p_to, '[)')
     and not exists (
       select 1 from public.bookings o
        where o.space_id = b.space_id and o.id <> b.id and public.booking_is_blocking(o.status)
          and (o.status <> 'payment_pending' or o.hold_expires_at is null or o.hold_expires_at > now())
          and tstzrange(o.starts_at, o.blocked_until, '[)') && tstzrange(p_from, p_to + make_interval(mins => b.buffer_minutes), '[)'))
    from public.bookings b where b.id = p_booking;
$$;

-- Check an extension and, when it is possible, offer it: a booking_extensions
-- row in payment_pending that payment_prepare_order() charges and
-- payment_capture() applies (re-checked there by the exclusion constraint).
-- One live offer per booking; asking for another end replaces it.
-- Returns { ok: true, extension_id, latest_possible_end }
--      or { ok: false, reason: not_after | step | max_stay | unavailable, latest_possible_end, max_minutes }
--      or { error: not_active | invalid }.
create or replace function public.booking_extension_prepare(
  p_booking uuid, p_driver uuid, p_new_ends timestamptz, p_extra_parking_paise int, p_extra_total_paise int)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  b public.bookings;
  max_min int;
  latest timestamptz;
  cap timestamptz;
  latest_out timestamptz;
  ext public.booking_extensions;
begin
  select * into b from public.bookings where id = p_booking and driver_id = p_driver for update;
  if not found then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  if b.status not in ('checked_in', 'active', 'extension_requested', 'overstayed') then
    return jsonb_build_object('error', 'not_active', 'status', b.status);
  end if;
  -- Lapsed holds on this space would still trip the exclusion constraint when
  -- the extension is applied, so expire them now (as the rush sweep does).
  update public.bookings set status = 'expired'
   where space_id = b.space_id and status = 'payment_pending' and hold_expires_at <= now();

  select max_duration_minutes into max_min from public.property_pricing where property_id = b.property_id;
  max_min := coalesce(max_min, 1440);

  -- Latest end the space allows right now, for the "you can extend until" hint.
  cap := least(b.starts_at + make_interval(mins => max_min), b.ends_at + interval '24 hours');
  latest := b.ends_at;
  while latest + interval '30 minutes' <= cap and public.booking_window_free(b.id, latest, latest + interval '30 minutes') loop
    latest := latest + interval '30 minutes';
  end loop;
  latest_out := case when latest > b.ends_at then latest end;

  if p_new_ends <= b.ends_at then
    return jsonb_build_object('ok', false, 'reason', 'not_after', 'latest_possible_end', latest_out);
  end if;
  if extract(epoch from p_new_ends)::bigint % 1800 <> 0 then
    return jsonb_build_object('ok', false, 'reason', 'step', 'latest_possible_end', latest_out);
  end if;
  if p_new_ends > b.starts_at + make_interval(mins => max_min) then
    return jsonb_build_object('ok', false, 'reason', 'max_stay', 'max_minutes', max_min, 'latest_possible_end', latest_out);
  end if;
  if not public.booking_window_free(b.id, b.ends_at, p_new_ends) then
    return jsonb_build_object('ok', false, 'reason', 'unavailable', 'latest_possible_end', latest_out);
  end if;
  if p_extra_total_paise is null or p_extra_parking_paise is null or p_extra_parking_paise < 0
     or p_extra_total_paise < 100 or p_extra_total_paise < p_extra_parking_paise then
    return jsonb_build_object('error', 'invalid');
  end if;

  -- Older offers (another end, or made before an earlier extension) lapse.
  update public.booking_extensions set status = 'expired'
   where booking_id = b.id and status = 'payment_pending'
     and (requested_ends_at <> p_new_ends or previous_ends_at <> b.ends_at);
  select * into ext from public.booking_extensions
   where booking_id = b.id and status = 'payment_pending' and requested_ends_at = p_new_ends and previous_ends_at = b.ends_at
   order by created_at desc limit 1;
  if found then
    update public.booking_extensions
       set extra_parking_fee_paise = p_extra_parking_paise, extra_total_paise = p_extra_total_paise
     where id = ext.id;
  else
    insert into public.booking_extensions (booking_id, previous_ends_at, requested_ends_at, status, extra_parking_fee_paise, extra_total_paise)
    values (b.id, b.ends_at, p_new_ends, 'payment_pending', p_extra_parking_paise, p_extra_total_paise)
    returning * into ext;
  end if;
  return jsonb_build_object('ok', true, 'extension_id', ext.id, 'latest_possible_end', latest_out);
end $$;

-- ---------------------------------------------------------------------------
-- Review of the space and the owner, once per completed booking. Stored as a
-- driver_to_host review: overall = the space's stars, ratings.communication =
-- the owner's (as the listing pages read them).
-- Returns the app's Review, or { error: invalid | not_completed | already }.
-- ---------------------------------------------------------------------------
create or replace function public.booking_review_create(
  p_booking uuid, p_driver uuid, p_parking_rating int, p_owner_rating int, p_comment text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  b public.bookings;
  rv public.reviews;
begin
  select * into b from public.bookings where id = p_booking and driver_id = p_driver for update;
  if not found then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  if p_parking_rating is null or p_owner_rating is null or p_parking_rating not between 1 and 5 or p_owner_rating not between 1 and 5
     or char_length(coalesce(p_comment, '')) > 1000 then
    return jsonb_build_object('error', 'invalid');
  end if;
  if b.status <> 'completed' then
    return jsonb_build_object('error', 'not_completed', 'status', b.status);
  end if;
  begin
    insert into public.reviews (booking_id, author_id, subject_id, direction, ratings, overall, comment)
    values (b.id, p_driver, b.host_id, 'driver_to_host',
            jsonb_build_object('parking', p_parking_rating, 'communication', p_owner_rating),
            p_parking_rating, nullif(btrim(coalesce(p_comment, '')), ''))
    returning * into rv;
  exception when unique_violation then
    return jsonb_build_object('error', 'already');
  end;
  insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
  values (b.host_id, 'review', 'New review', 'A driver rated their stay ' || p_parking_rating || ' out of 5.',
          '/host/bookings', b.id, 'review:host:' || b.id)
  on conflict (dedupe_key) do nothing;
  return jsonb_build_object(
    'id', rv.id, 'booking_id', b.id,
    'author_name', (select split_part(coalesce(nullif(btrim(full_name), ''), 'Driver'), ' ', 1) from public.profiles where id = p_driver),
    'parking_rating', p_parking_rating, 'owner_rating', p_owner_rating, 'comment', rv.comment, 'created_at', rv.created_at);
end $$;

-- ---------------------------------------------------------------------------
-- A problem reported from the driver app becomes a dispute, so it shows up in
-- the admin space's disputes queue. Returns { id }.
-- ---------------------------------------------------------------------------
create or replace function public.booking_issue_create(p_booking uuid, p_driver uuid, p_category text, p_message text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  b public.bookings;
  label text;
  did uuid;
begin
  select * into b from public.bookings where id = p_booking and driver_id = p_driver;
  if not found then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  label := case p_category
    when 'access' then 'Can''t get in' when 'space_taken' then 'Space is occupied' when 'safety' then 'Safety concern'
    when 'payment' then 'Payment problem' when 'damage' then 'Damage to my vehicle' when 'other' then 'Something else' end;
  if label is null or char_length(btrim(coalesce(p_message, ''))) not between 10 and 1000 then
    return jsonb_build_object('error', 'invalid');
  end if;
  insert into public.disputes (booking_id, raised_by, reason, description)
  values (b.id, p_driver,
          case p_category when 'access' then 'gate_closed' when 'space_taken' then 'space_occupied' when 'damage' then 'damage' else 'other' end,
          label || ': ' || btrim(p_message))
  returning id into did;
  insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
  values (b.host_id, 'booking', 'A driver reported a problem',
          'ParkFee support is looking at booking ' || b.code || ' (' || lower(label) || ').', '/host/bookings', b.id, 'issue:host:' || did)
  on conflict (dedupe_key) do nothing;
  return jsonb_build_object('id', did);
end $$;

-- ---------------------------------------------------------------------------
-- Message to the owner, delivered as a notification in their app. Only while
-- the booking is a request, upcoming or in progress.
-- Returns { sent: true } or { error: invalid | not_allowed }.
-- ---------------------------------------------------------------------------
create or replace function public.booking_message_owner(p_booking uuid, p_driver uuid, p_message text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  b public.bookings;
  who text;
begin
  select * into b from public.bookings where id = p_booking and driver_id = p_driver;
  if not found then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  if char_length(btrim(coalesce(p_message, ''))) not between 1 and 500 then
    return jsonb_build_object('error', 'invalid');
  end if;
  if b.status not in ('pending_approval', 'payment_pending', 'confirmed', 'checked_in', 'active', 'extension_requested', 'overstayed') then
    return jsonb_build_object('error', 'not_allowed', 'status', b.status);
  end if;
  select split_part(coalesce(nullif(btrim(full_name), ''), 'Your guest'), ' ', 1) into who from public.profiles where id = p_driver;
  insert into public.notifications (user_id, kind, title, body, link, booking_id)
  values (b.host_id, 'message', 'Message from ' || coalesce(who, 'your guest') || ' (' || b.code || ')', btrim(p_message), '/host/bookings', b.id);
  return jsonb_build_object('sent', true);
end $$;

-- Server-only.
do $$
declare f text;
begin
  foreach f in array array[
    'public.booking_listing_json(uuid, uuid, uuid)',
    'public.driver_booking_id_by_key(uuid, text)',
    'public.booking_blocker(uuid, timestamptz, timestamptz)',
    'public.driver_booking_create(uuid, uuid, uuid, timestamptz, timestamptz, uuid, jsonb, text, text)',
    'public.driver_bookings_json(uuid, int)',
    'public.driver_booking_active_json(uuid)',
    'public.booking_check_in(uuid, uuid, text)',
    'public.booking_check_out(uuid, uuid)',
    'public.booking_window_free(uuid, timestamptz, timestamptz)',
    'public.booking_extension_prepare(uuid, uuid, timestamptz, int, int)',
    'public.booking_review_create(uuid, uuid, int, int, text)',
    'public.booking_issue_create(uuid, uuid, text, text)',
    'public.booking_message_owner(uuid, uuid, text)',
    'public.driver_booking_json(uuid, uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
