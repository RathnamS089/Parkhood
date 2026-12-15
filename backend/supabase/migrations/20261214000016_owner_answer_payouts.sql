-- Pay first, then the owner answers; owner earnings and payout records.
--
-- * Request-to-book now works like a ride app: the driver pays straight away
--   (a 10-minute payment hold, as for instant book), then the owner has
--   owner_answer_minutes (default 15, never past the start) to accept or
--   decline. Accept confirms the booking; decline or no answer cancels or
--   expires it and opens a full refund (fees included) for the server to send
--   to Razorpay.
--     payment_pending --paid--> pending_approval --accept--> confirmed
--                                                --decline--> cancelled (+ refund)
--                                                --no answer--> expired (+ refund)
--   Instant-book spaces are unchanged: paid means confirmed.
-- * Owner earnings: one host_earnings row per confirmed booking (parking fee
--   minus the commission_bps commission, 15% by default). It becomes
--   "eligible" payout_hold_hours (24) after the booking ends, unless the
--   booking was cancelled, and the owner can ask for a payout of what is
--   eligible. A payout here is a record only: no money moves until ParkFee
--   pays it by hand or Razorpay Route (which needs the owner's KYC) is set up.
--
-- Re-creates driver_booking_create() (000013), payment_capture() and
-- booking_cancel_by_driver() (000010) and driver_booking_json() (000013), so
-- run this file after those. Safe to re-run: columns and indexes "if not
-- exists", rows "on conflict do nothing", functions "create or replace".
-- Every function is server-only (service role); execute is revoked from
-- anon and authenticated.

do $$
begin
  if to_regprocedure('public.driver_booking_json(uuid, uuid)') is null
     or to_regprocedure('public.payment_capture(text, text, int, text)') is null
     or to_regprocedure('public.booking_hold_create(uuid, uuid, uuid, timestamptz, timestamptz, uuid, jsonb)') is null then
    raise exception 'Run 20261210000010_payments.sql, 20261210000011_booking_rush.sql and 20261211000013_driver_bookings.sql first.';
  end if;
end $$;

-- Set when the driver booked a request-to-book space: payment moves it to
-- pending_approval instead of confirmed.
alter table public.bookings add column if not exists needs_approval boolean not null default false;

insert into public.booking_transitions (from_status, to_status) values
  ('payment_pending', 'pending_approval'),
  ('pending_approval', 'confirmed')
on conflict do nothing;

insert into public.platform_config (key, value, description) values
  ('owner_answer_minutes', '15', 'Minutes an owner has to accept or decline a paid booking request (never past the start)'),
  ('payout_hold_hours', '24', 'Hours after a booking ends before its earnings can be paid out')
on conflict (key) do nothing;

-- Payout records: who asked, the bank reference ParkFee typed when it paid,
-- and when. One open request per owner at a time.
alter table public.payouts add column if not exists reference text check (char_length(reference) <= 100);
alter table public.payouts add column if not exists processed_at timestamptz;
create unique index if not exists payouts_one_open_request on public.payouts (host_id) where status = 'pending';
create index if not exists host_earnings_payout_idx on public.host_earnings (payout_id) where payout_id is not null;

-- ---------------------------------------------------------------------------
-- Create a booking (000013), changed for request-to-book: a payment hold with
-- needs_approval instead of an unpaid request. The owner hears about it once
-- it is paid (payment_capture below).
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

  -- Same window rules as backend/lib/bookings/rules.ts and search_parking().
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
    -- Request to book: the driver pays first (a 10-minute hold, outside the
    -- rush line), then the owner answers. Holds on this space that ran out
    -- go back on sale first. First fitting space that is free; the exclusion
    -- constraint decides a race, as in booking_hold_create.
    update public.bookings set status = 'expired'
     where property_id = p_property and status = 'payment_pending' and hold_expires_at <= now();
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
          buffer_minutes, status, hold_expires_at, needs_approval, parking_fee_paise, service_fee_paise, tax_paise, total_paise,
          commission_paise, host_payout_paise, price_breakdown, cancellation_policy, is_demo)
        values (p_property, sp.id, prop.host_id, p_driver, v.id,
          jsonb_build_object('vehicle_class', v.vehicle_class, 'registration_number', v.registration_number, 'make_model', v.make_model),
          p_starts, p_ends, prop.buffer_minutes, 'payment_pending',
          now() + make_interval(mins => public.config_int('hold_minutes', 10)), true,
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
    r := jsonb_build_object('booking_id', bid);
  end if;

  update public.bookings set idempotency_key = p_idempotency_key, terms_version = p_terms_version where id = bid;
  return r;
end $$;

-- ---------------------------------------------------------------------------
-- A payment was captured (000010), changed for request-to-book: a paid
-- request waits for the owner (pending_approval, answer-by in
-- hold_expires_at) and the owner is told; instant book is confirmed as
-- before. Outcomes as in 000010, plus 'requested'.
-- ---------------------------------------------------------------------------
create or replace function public.payment_capture(
  p_order_id text, p_payment_id text, p_amount_paise int, p_method text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  p public.payments;
  b public.bookings;
  e public.booking_extensions;
  outcome text;
  rid uuid;
  bps int;
  extra_commission int;
  answer_by timestamptz;
begin
  select * into p from public.payments where provider_order_id = p_order_id for update;
  if not found then
    return jsonb_build_object('outcome', 'unknown_order');
  end if;
  if p.status in ('captured', 'refunded', 'partially_refunded') then
    return jsonb_build_object(
      'outcome', case when p.provider_payment_id = p_payment_id then 'already' else 'duplicate' end,
      'booking_id', p.booking_id, 'payment_row', p.id);
  end if;
  if p_amount_paise <> p.amount_paise then
    raise exception 'amount mismatch for %: expected %, got %', p_order_id, p.amount_paise, p_amount_paise
      using errcode = '22023';
  end if;

  update public.payments
     set status = 'captured', provider_payment_id = p_payment_id, method = p_method,
         failure_reason = null, verified_at = now()
   where id = p.id;

  select * into b from public.bookings where id = p.booking_id for update;

  if p.purpose = 'booking' then
    answer_by := least(now() + make_interval(mins => public.config_int('owner_answer_minutes', 15)), b.starts_at);
    if b.status = 'payment_pending' and b.needs_approval and answer_by > now() then
      -- Paid request: the owner answers next. The space stays held meanwhile.
      update public.bookings set status = 'pending_approval', hold_expires_at = answer_by where id = b.id;
      insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key) values
        (b.driver_id, 'booking', 'Paid. Waiting for the owner',
         'The owner has until ' || to_char(answer_by at time zone 'Asia/Kolkata', 'HH12:MI AM')
           || ' to accept. If they decline or don''t answer, you get a full refund.',
         '/bookings/' || b.id, b.id, 'requested:driver:' || b.id),
        (b.host_id, 'booking', 'New paid booking request',
         'A driver paid to park on ' || to_char(b.starts_at at time zone 'Asia/Kolkata', 'DD Mon, HH12:MI AM')
           || '. Accept or decline by ' || to_char(answer_by at time zone 'Asia/Kolkata', 'HH12:MI AM') || '.',
         '/host', b.id, 'requested:host:' || b.id)
      on conflict (dedupe_key) do nothing;
      outcome := 'requested';
    elsif b.status = 'payment_pending' and not b.needs_approval then
      -- Still held (the exclusion constraint kept the slot ours even if the
      -- timer ran out a moment ago and the sweep hasn't run yet).
      update public.bookings set status = 'confirmed', hold_expires_at = null where id = b.id;
      insert into public.host_earnings (booking_id, host_id, gross_paise, commission_paise, net_paise)
      values (b.id, b.host_id, b.parking_fee_paise, b.commission_paise, b.host_payout_paise)
      on conflict (booking_id) do nothing;
      insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key) values
        (b.driver_id, 'booking', 'Booking confirmed',
         'Payment received. The exact address and entry steps are now in your booking.',
         '/bookings/' || b.id, b.id, 'confirmed:driver:' || b.id),
        (b.host_id, 'booking', 'New booking',
         'A driver booked your space for ' || to_char(b.starts_at at time zone 'Asia/Kolkata', 'DD Mon, HH12:MI AM') || '.',
         '/host', b.id, 'confirmed:host:' || b.id)
      on conflict (dedupe_key) do nothing;
      outcome := 'confirmed';
    else
      -- Hold over, cancelled, or a request that would start before the owner could answer.
      if b.status = 'payment_pending' then
        update public.bookings set status = 'expired' where id = b.id;
      end if;
      outcome := 'refund_due';
    end if;
  else
    select * into e from public.booking_extensions where id = p.extension_id for update;
    if e.status = 'payment_pending' and b.status in ('checked_in', 'active', 'extension_requested', 'overstayed') then
      begin
        update public.bookings set ends_at = e.requested_ends_at where id = b.id;
        update public.booking_extensions set status = 'approved' where id = e.id;
        bps := public.config_int('commission_bps', 1500);
        extra_commission := round(e.extra_parking_fee_paise * bps / 10000.0)::int;
        update public.host_earnings
           set gross_paise = gross_paise + e.extra_parking_fee_paise,
               commission_paise = commission_paise + extra_commission,
               net_paise = net_paise + e.extra_parking_fee_paise - extra_commission
         where booking_id = b.id;
        outcome := 'extended';
      exception when exclusion_violation then
        update public.booking_extensions set status = 'rejected' where id = e.id;
        outcome := 'refund_due';
      end;
    else
      outcome := 'refund_due';
    end if;
  end if;

  if outcome = 'refund_due' then
    rid := public.refund_open(p.id, p.amount_paise,
      case when p.purpose = 'booking' then 'Paid after the hold ended' else 'Extension no longer possible' end, null);
    insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
    values (b.driver_id, 'payment', 'Payment refunded',
            'Your payment arrived after the space was released, so we are refunding it in full.',
            '/bookings/' || b.id, b.id, 'late-refund:' || p.id)
    on conflict (dedupe_key) do nothing;
  end if;

  return jsonb_build_object('outcome', outcome, 'booking_id', b.id, 'payment_row', p.id,
    'refund_id', rid, 'refund_paise', case when rid is null then 0 else p.amount_paise end);
end $$;

-- ---------------------------------------------------------------------------
-- Internal: end a request the owner declined (p_why 'declined') or didn't
-- answer in time ('expired'). The space goes back on sale and a paid request
-- gets a full refund row (fees included) for the server to send to Razorpay.
-- Returns { booking_id, outcome, refund_id, refund_paise, provider_payment_id }.
-- ---------------------------------------------------------------------------
create or replace function public.booking_request_close(p_booking uuid, p_why text, p_actor uuid, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  b public.bookings;
  p public.payments;
  rid uuid;
  who text;
  amount text;
begin
  if p_why not in ('declined', 'expired') then
    raise exception 'bad reason %', p_why using errcode = '22023';
  end if;
  select * into b from public.bookings where id = p_booking for update;
  if not found or b.status <> 'pending_approval' then
    return jsonb_build_object('booking_id', p_booking, 'outcome', 'unchanged');
  end if;
  select * into p from public.payments
   where booking_id = b.id and purpose = 'booking' and status = 'captured'
   order by verified_at desc nulls last limit 1;

  if p_why = 'declined' then
    update public.bookings
       set status = 'cancelled', cancelled_by = 'host', hold_expires_at = null,
           cancel_reason = left(coalesce(nullif(btrim(p_reason), ''), 'Owner declined the request'), 500)
     where id = b.id;
  else
    update public.bookings set status = 'expired', hold_expires_at = null where id = b.id;
  end if;
  -- Nothing was earned on a request that never went ahead.
  update public.host_earnings set gross_paise = 0, commission_paise = 0, adjustments_paise = 0, net_paise = 0, status = 'reversed'
   where booking_id = b.id and status in ('pending', 'eligible');

  if p.id is not null then
    rid := public.refund_open(p.id, b.total_paise,
      case p_why when 'declined' then 'Owner declined the request' else 'Owner did not answer in time' end, p_actor);
  end if;
  select split_part(coalesce(nullif(btrim(full_name), ''), 'The owner'), ' ', 1) into who from public.profiles where id = b.host_id;
  amount := '₹' || to_char(b.total_paise / 100.0, 'FM999999990.00');

  insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
  values (b.driver_id, 'booking',
          case p_why when 'declined' then coalesce(who, 'The owner') || ' declined your request'
                     else 'No answer from ' || coalesce(who, 'the owner') end,
          case when rid is not null then 'Your full ' || amount || ' is being refunded. Banks usually take 5 to 7 working days.'
               else 'Nothing was charged.' end,
          '/bookings/' || b.id, b.id, 'request-' || p_why || ':driver:' || b.id)
  on conflict (dedupe_key) do nothing;
  if p_why = 'expired' then
    insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
    values (b.host_id, 'booking', 'Booking request expired',
            'You didn''t answer in time, so the driver got a full refund and the space is free again.',
            '/host', b.id, 'request-expired:host:' || b.id)
    on conflict (dedupe_key) do nothing;
  end if;

  return jsonb_build_object('booking_id', b.id, 'outcome', p_why, 'refund_id', rid,
    'refund_paise', case when rid is null then 0 else b.total_paise end, 'provider_payment_id', p.provider_payment_id);
end $$;

-- ---------------------------------------------------------------------------
-- The owner accepts or declines a request on one of their spaces.
-- Returns { booking_id, outcome: confirmed | payment_pending | declined, refund_* }
--      or { error: not_pending (+ status) | expired (+ refund_*) }.
-- A request from before pay-first (unpaid) moves to a 10-minute payment hold
-- when accepted, as it used to.
-- ---------------------------------------------------------------------------
create or replace function public.owner_booking_answer(p_booking uuid, p_host uuid, p_accept boolean, p_reason text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  b public.bookings;
  paid boolean;
  who text;
begin
  select * into b from public.bookings where id = p_booking and host_id = p_host for update;
  if not found then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  if b.status <> 'pending_approval' then
    return jsonb_build_object('error', 'not_pending', 'status', b.status);
  end if;
  if (b.hold_expires_at is not null and b.hold_expires_at <= now()) or b.starts_at <= now() then
    return public.booking_request_close(b.id, 'expired', null, null) || jsonb_build_object('error', 'expired');
  end if;
  if not p_accept then
    return public.booking_request_close(b.id, 'declined', p_host, p_reason);
  end if;

  paid := exists (select 1 from public.payments where booking_id = b.id and purpose = 'booking' and status = 'captured');
  select split_part(coalesce(nullif(btrim(full_name), ''), 'The owner'), ' ', 1) into who from public.profiles where id = b.host_id;
  if not paid then
    update public.bookings set status = 'payment_pending', needs_approval = false,
           hold_expires_at = now() + make_interval(mins => public.config_int('hold_minutes', 10))
     where id = b.id;
    insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
    values (b.driver_id, 'booking', 'Request accepted', 'Pay within 10 minutes to confirm your parking.',
            '/checkout?booking=' || b.id, b.id, 'accepted:driver:' || b.id)
    on conflict (dedupe_key) do nothing;
    return jsonb_build_object('booking_id', b.id, 'outcome', 'payment_pending');
  end if;

  update public.bookings set status = 'confirmed', hold_expires_at = null where id = b.id;
  insert into public.host_earnings (booking_id, host_id, gross_paise, commission_paise, net_paise)
  values (b.id, b.host_id, b.parking_fee_paise, b.commission_paise, b.host_payout_paise)
  on conflict (booking_id) do nothing;
  insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
  values (b.driver_id, 'booking', coalesce(who, 'The owner') || ' accepted. You''re booked',
          'The exact address and entry steps are now in your booking.',
          '/bookings/' || b.id, b.id, 'confirmed:driver:' || b.id)
  on conflict (dedupe_key) do nothing;
  return jsonb_build_object('booking_id', b.id, 'outcome', 'confirmed');
end $$;

-- ---------------------------------------------------------------------------
-- Expire requests the owner didn't answer in time (cron, and lazily before
-- the owner's or driver's bookings are read). Optional scope: one host or
-- one driver. Returns the closes, with refunds for the server to send.
-- ---------------------------------------------------------------------------
create or replace function public.owner_requests_expire(p_host uuid default null, p_driver uuid default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
  out jsonb := '[]'::jsonb;
begin
  for r in
    select id from public.bookings
     where status = 'pending_approval' and (hold_expires_at <= now() or starts_at <= now())
       and (p_host is null or host_id = p_host) and (p_driver is null or driver_id = p_driver)
     order by hold_expires_at
     limit 100
     for update skip locked
  loop
    out := out || jsonb_build_array(public.booking_request_close(r.id, 'expired', null, null));
  end loop;
  return out;
end $$;

-- ---------------------------------------------------------------------------
-- Driver cancels (000010), changed: a paid request the owner hasn't accepted
-- yet is refunded in full, whatever the policy, and the owner is told.
-- ---------------------------------------------------------------------------
create or replace function public.booking_cancel_by_driver(p_booking uuid, p_driver uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b public.bookings;
  p public.payments;
  due int := 0;
  rid uuid;
  kept_fee int;
begin
  select * into b from public.bookings where id = p_booking and driver_id = p_driver for update;
  if not found then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  if b.status not in ('pending_approval', 'payment_pending', 'confirmed') or b.starts_at <= now() then
    return jsonb_build_object('error', 'not_cancellable');
  end if;

  select * into p from public.payments
   where booking_id = b.id and purpose = 'booking' and status = 'captured'
   order by verified_at desc nulls last limit 1;
  if found then
    due := case when b.status = 'pending_approval' then b.total_paise
                else public.refund_due_paise(b.cancellation_policy, b.starts_at, b.total_paise, b.parking_fee_paise, now()) end;
  end if;

  update public.bookings
     set status = 'cancelled', cancelled_by = 'driver', cancel_reason = left(nullif(p_reason, ''), 500), hold_expires_at = null
   where id = b.id;

  -- The host keeps the part of the parking fee that isn't refunded.
  kept_fee := greatest(b.parking_fee_paise - least(due, b.parking_fee_paise), 0);
  update public.host_earnings
     set gross_paise = kept_fee,
         commission_paise = case when b.parking_fee_paise = 0 then 0
                                 else round(kept_fee * b.commission_paise / b.parking_fee_paise::numeric)::int end,
         net_paise = kept_fee - case when b.parking_fee_paise = 0 then 0
                                     else round(kept_fee * b.commission_paise / b.parking_fee_paise::numeric)::int end,
         status = case when kept_fee = 0 then 'reversed' else status end
   where booking_id = b.id and status in ('pending', 'eligible');

  if due > 0 then
    rid := public.refund_open(p.id, due, 'Cancelled by driver', p_driver);
  end if;

  if b.status in ('confirmed', 'pending_approval') then
    insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
    values (b.host_id, 'booking', case when b.status = 'confirmed' then 'Booking cancelled' else 'Booking request withdrawn' end,
            'A driver cancelled their ' || case when b.status = 'confirmed' then 'booking' else 'request' end || ' for '
              || to_char(b.starts_at at time zone 'Asia/Kolkata', 'DD Mon, HH12:MI AM') || '.',
            '/host', b.id, 'cancelled:host:' || b.id)
    on conflict (dedupe_key) do nothing;
  end if;

  return jsonb_build_object('booking_id', b.id, 'refund_id', rid, 'refund_paise', case when rid is null then 0 else due end,
    'provider_payment_id', p.provider_payment_id);
end $$;

-- ---------------------------------------------------------------------------
-- The owner's bookings (newest start first), or one of them. The server masks
-- the plate before anything leaves it; the bay is the space's place in label
-- order. answer_by is set while a request waits for the owner.
-- ---------------------------------------------------------------------------
create or replace function public.owner_bookings_json(p_host uuid, p_booking uuid default null, p_limit int default 200)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x.j order by x.starts_at desc, x.created_at desc), '[]'::jsonb)
  from (
    select b.starts_at, b.created_at, jsonb_build_object(
      'id', b.id, 'reference', b.code, 'property_id', b.property_id, 'property_title', pr.title,
      'bay', (select count(*) from public.parking_spaces s2 where s2.property_id = b.property_id and s2.label <= s.label),
      'driver_name', coalesce(nullif(btrim(dp.full_name), ''), 'Driver'),
      'vehicle_class', coalesce(b.vehicle_snapshot ->> 'vehicle_class', v.vehicle_class::text),
      'registration_number', coalesce(b.vehicle_snapshot ->> 'registration_number', v.registration_number),
      'make_model', coalesce(b.vehicle_snapshot ->> 'make_model', v.make_model),
      'starts_at', b.starts_at, 'ends_at', b.ends_at, 'db_status', b.status,
      'payment_status', public.booking_payment_status(b.id),
      'answer_by', case when b.status = 'pending_approval' then b.hold_expires_at end,
      'parking_fee_paise', b.parking_fee_paise, 'commission_paise', b.commission_paise, 'host_payout_paise', b.host_payout_paise,
      'total_paise', b.total_paise,
      'refund_paise', (select coalesce(sum(amount_paise), 0) from public.refunds r where r.booking_id = b.id and r.status <> 'failed'),
      'cancelled_by', b.cancelled_by, 'cancel_reason', b.cancel_reason,
      'checked_in_at', ps.checked_in_at, 'checked_out_at', ps.checked_out_at, 'created_at', b.created_at) as j
    from public.bookings b
    join public.properties pr on pr.id = b.property_id
    join public.parking_spaces s on s.id = b.space_id
    left join public.profiles dp on dp.id = b.driver_id
    left join public.vehicles v on v.id = b.vehicle_id
    left join public.parking_sessions ps on ps.booking_id = b.id
    where b.host_id = p_host and (p_booking is null or b.id = p_booking)
      -- A driver who is still paying hasn't asked the owner anything yet.
      and not (b.status = 'payment_pending' and b.needs_approval)
    order by b.starts_at desc, b.created_at desc
    limit least(greatest(p_limit, 1), 500)
  ) x;
$$;

-- ---------------------------------------------------------------------------
-- Earnings become eligible for a payout payout_hold_hours after the booking
-- ends (time for a problem to be reported), unless it went ahead no further.
-- ---------------------------------------------------------------------------
create or replace function public.host_earnings_release(p_host uuid)
returns int language plpgsql volatile security definer set search_path = public as $$
declare n int;
begin
  update public.host_earnings e
     set status = 'eligible', eligible_at = now()
    from public.bookings b
   where e.booking_id = b.id and e.host_id = p_host and e.status = 'pending' and e.net_paise > 0
     and b.status in ('confirmed', 'checked_in', 'active', 'extension_requested', 'overstayed', 'completed', 'no_show')
     and b.ends_at <= now() - make_interval(hours => public.config_int('payout_hold_hours', 24));
  get diagnostics n = row_count;
  return n;
end $$;

-- The owner's earnings ledger and payout records, after releasing what is due.
create or replace function public.owner_earnings_json(p_host uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  perform public.host_earnings_release(p_host);
  return jsonb_build_object(
    'commission_bps', public.config_int('commission_bps', 1500),
    'payout_hold_hours', public.config_int('payout_hold_hours', 24),
    'payout_account_status', (select payout_account_status from public.hosts where user_id = p_host),
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'booking_id', e.booking_id, 'reference', b.code, 'property_id', b.property_id, 'property_title', pr.title,
        'driver_name', coalesce(nullif(btrim(dp.full_name), ''), 'Driver'), 'starts_at', b.starts_at, 'ends_at', b.ends_at,
        'booking_status', b.status, 'gross_paise', e.gross_paise, 'commission_paise', e.commission_paise,
        'adjustments_paise', e.adjustments_paise, 'net_paise', e.net_paise, 'status', e.status,
        'eligible_at', e.eligible_at, 'payout_id', e.payout_id, 'created_at', e.created_at)
        order by b.ends_at desc)
      from public.host_earnings e
      join public.bookings b on b.id = e.booking_id
      join public.properties pr on pr.id = b.property_id
      left join public.profiles dp on dp.id = b.driver_id
      where e.host_id = p_host), '[]'::jsonb),
    'payouts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', po.id, 'amount_paise', po.amount_paise, 'status', po.status, 'reference', po.reference,
        'created_at', po.created_at, 'processed_at', po.processed_at,
        'bookings', (select count(*) from public.host_earnings e where e.payout_id = po.id))
        order by po.created_at desc)
      from public.payouts po where po.host_id = p_host), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------------
-- The owner asks for what is eligible. A record only: the payouts row waits
-- in 'pending' for ParkFee to pay it (payout_mark), because sending money to
-- an owner's bank needs Razorpay Route and the owner's KYC.
-- Returns { payout_id, amount_paise, bookings } or { error: open | nothing }.
-- ---------------------------------------------------------------------------
create or replace function public.owner_payout_request(p_host uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  open_id uuid;
  amount int;
  cnt int;
  pid uuid;
begin
  perform 1 from public.hosts where user_id = p_host for update;
  if not found then
    raise exception 'host not found' using errcode = 'P0002';
  end if;
  select id into open_id from public.payouts where host_id = p_host and status = 'pending';
  if open_id is not null then
    return jsonb_build_object('error', 'open', 'payout_id', open_id);
  end if;
  perform public.host_earnings_release(p_host);
  select coalesce(sum(net_paise), 0), count(*) into amount, cnt
    from public.host_earnings where host_id = p_host and status = 'eligible' and payout_id is null;
  if amount <= 0 then
    return jsonb_build_object('error', 'nothing');
  end if;
  insert into public.payouts (host_id, amount_paise, status) values (p_host, amount, 'pending') returning id into pid;
  update public.host_earnings set status = 'in_payout', payout_id = pid
   where host_id = p_host and status = 'eligible' and payout_id is null;
  insert into public.notifications (user_id, kind, title, body, link, dedupe_key)
  values (p_host, 'payout', 'Payout requested',
          '₹' || to_char(amount / 100.0, 'FM999999990.00') || ' from ' || cnt || ' booking' || case when cnt = 1 then '' else 's' end
            || ' is recorded. ParkFee sends it to your bank by hand until automatic payouts are switched on.',
          '/host/earnings', 'payout:' || pid);
  return jsonb_build_object('payout_id', pid, 'amount_paise', amount, 'bookings', cnt);
end $$;

-- ParkFee records what happened to a payout (by hand from the SQL editor or a
-- future admin screen): processing, processed (with the bank reference) or
-- failed (the earnings go back to eligible).
create or replace function public.payout_mark(p_payout uuid, p_status text, p_reference text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare po public.payouts;
begin
  if p_status not in ('processing', 'processed', 'failed') then
    raise exception 'bad payout status %', p_status using errcode = '22023';
  end if;
  select * into po from public.payouts where id = p_payout for update;
  if not found then
    raise exception 'payout not found' using errcode = 'P0002';
  end if;
  if po.status in ('processed', 'failed', 'reversed') then
    return jsonb_build_object('error', 'final', 'status', po.status);
  end if;
  update public.payouts
     set status = p_status, reference = coalesce(left(nullif(btrim(p_reference), ''), 100), reference),
         processed_at = case when p_status = 'processed' then now() else processed_at end
   where id = po.id;
  if p_status = 'processed' then
    update public.host_earnings set status = 'paid' where payout_id = po.id;
    insert into public.notifications (user_id, kind, title, body, link, dedupe_key)
    values (po.host_id, 'payout', 'Payout sent',
            '₹' || to_char(po.amount_paise / 100.0, 'FM999999990.00') || ' is on its way to your bank.',
            '/host/earnings', 'payout-paid:' || po.id)
    on conflict (dedupe_key) do nothing;
  elsif p_status = 'failed' then
    update public.host_earnings set status = 'eligible', payout_id = null where payout_id = po.id;
  end if;
  return jsonb_build_object('payout_id', po.id, 'status', p_status);
end $$;

-- ---------------------------------------------------------------------------
-- driver_booking_json() from 000013, plus who cancelled and whether the
-- booking waits for (or waited for) the owner's answer.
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
    'needs_approval', b.needs_approval,
    'cancelled_by', b.cancelled_by,
    'created_at', b.created_at)
  from public.bookings b
  join public.properties pr on pr.id = b.property_id
  left join public.property_private pp on pp.property_id = pr.id
  left join public.profiles hp on hp.id = b.host_id
  left join public.vehicles v on v.id = b.vehicle_id
  left join public.parking_sessions s on s.booking_id = b.id
  where b.id = p_booking and b.driver_id = p_driver;
$$;

-- Server-only.
do $$
declare f text;
begin
  foreach f in array array[
    'public.driver_booking_create(uuid, uuid, uuid, timestamptz, timestamptz, uuid, jsonb, text, text)',
    'public.payment_capture(text, text, int, text)',
    'public.booking_request_close(uuid, text, uuid, text)',
    'public.owner_booking_answer(uuid, uuid, boolean, text)',
    'public.owner_requests_expire(uuid, uuid)',
    'public.booking_cancel_by_driver(uuid, uuid, text)',
    'public.owner_bookings_json(uuid, uuid, int)',
    'public.host_earnings_release(uuid)',
    'public.owner_earnings_json(uuid)',
    'public.owner_payout_request(uuid)',
    'public.payout_mark(uuid, text, text)',
    'public.driver_booking_json(uuid, uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
