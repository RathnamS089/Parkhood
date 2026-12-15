-- Cash on arrival: drivers pay the owner in cash at the space. ParkFee takes
-- no payment, charges no fee or commission and pays nothing out.
--
-- * Booking: instant-book spaces are confirmed straight away (still through
--   the rush line, so two drivers can never take the same time);
--   request-to-book spaces wait in pending_approval for owner_answer_minutes
--   (never past the start). Decline or no answer just frees the time: there
--   is nothing to refund.
--     instant:  confirmed
--     request:  pending_approval --accept--> confirmed
--                                --decline--> cancelled
--                                --no answer--> expired
--   Cancelling is free for the driver. An owner who cancels owes nothing
--   either; the driver is told.
-- * Cash: bookings.cash_status is due until the owner marks it received
--   (owner_booking_cash), or reports it not received, which opens a
--   'cash_not_received' dispute for the admin space. The amount is the
--   parking fee plus approved extensions plus any overstay
--   (booking_cash_json). Check-in tells the owner "Driver arrived: collect
--   ₹X cash". Extensions are applied straight away (booking_extend) and the
--   owner is told how much more to collect.
-- * commission_bps becomes 0: new bookings keep commission 0 and the whole
--   parking fee as host_payout. Holds still waiting for a payment are
--   expired.
-- * The payment, refund, earnings and payout functions are dropped. Their
--   tables (payments, refunds, host_earnings, payouts,
--   payment_webhook_events) stay, with whatever history they hold, but
--   nothing writes to them any more.
--
-- Re-creates driver_booking_create, booking_request_close,
-- owner_booking_answer, booking_cancel_by_driver, booking_cancel_by_host,
-- booking_check_in, owner_booking_check_in, driver_booking_json,
-- owner_bookings_json and the admin read models, so run this file after
-- 20261215000017_owner_workspace.sql. Safe to re-run: columns "if not
-- exists", functions "create or replace", drops "if exists".

do $$
begin
  if to_regprocedure('public.owner_booking_check_in(uuid, uuid, text)') is null
     or to_regprocedure('public.booking_request_close(uuid, text, uuid, text)') is null
     or to_regprocedure('public.admin_booking_json(uuid)') is null then
    raise exception 'Run 20261211000012_admin.sql, 20261214000016_owner_answer_payouts.sql and 20261215000017_owner_workspace.sql first.';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Cash on the booking, no commission, no payment holds
-- ---------------------------------------------------------------------------
alter table public.bookings add column if not exists cash_status text not null default 'due'
  check (cash_status in ('due', 'received', 'not_received'));
alter table public.bookings add column if not exists cash_received_at timestamptz;
alter table public.bookings add column if not exists cash_reported_at timestamptz;

-- Bookings that finished before cash on arrival were paid online.
update public.bookings b set cash_status = 'received', cash_received_at = coalesce(b.cash_received_at, b.updated_at)
 where b.cash_status = 'due' and b.status = 'completed'
   and exists (select 1 from public.payments p where p.booking_id = b.id and p.status = 'captured');

update public.platform_config
   set value = '0', description = 'Platform commission in basis points. 0: drivers pay owners in cash and ParkFee takes nothing'
 where key = 'commission_bps';

-- Holds waiting for a payment can't be paid any more.
update public.bookings set status = 'expired', hold_expires_at = null where status = 'payment_pending';
update public.booking_extensions set status = 'expired' where status = 'payment_pending';

-- A host can report that the driver's cash never arrived.
alter table public.disputes drop constraint if exists disputes_reason_check;
alter table public.disputes add constraint disputes_reason_check check (reason in
  ('host_no_show', 'gate_closed', 'space_occupied', 'vehicle_does_not_fit', 'wrong_space',
   'overstay', 'damage', 'overcharge', 'other', 'cash_not_received'));

-- ---------------------------------------------------------------------------
-- What the driver hands the owner: the parking fee, approved extensions and
-- any overstay. Bookings that never went ahead owe nothing ('none').
-- ---------------------------------------------------------------------------
create or replace function public.booking_cash_json(p_booking uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'amount_paise', (b.total_paise
       + coalesce((select sum(x.extra_total_paise) from public.booking_extensions x where x.booking_id = b.id and x.status = 'approved'), 0)
       + coalesce((select s.overstay_paise from public.parking_sessions s where s.booking_id = b.id), 0))::int,
    'status', case when b.cash_status = 'due'
                    and b.status in ('cancelled', 'expired', 'no_show', 'refund_pending', 'refunded', 'payment_pending') then 'none'
                   else b.cash_status end,
    'received_at', b.cash_received_at,
    'reported_at', b.cash_reported_at)
  from public.bookings b where b.id = p_booking;
$$;

-- '₹120' or '₹120.50'.
create or replace function public.format_inr(p_paise int)
returns text language sql immutable as $$
  select '₹' || case when p_paise % 100 = 0 then to_char(p_paise / 100, 'FM9999999990')
                     else to_char(p_paise / 100.0, 'FM9999999990.00') end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Booking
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
  minutes int;
  r jsonb;
  bid uuid;
  sp record;
  answer_by timestamptz;
  owner_name text;
  starts text;
begin
  -- A retry with the same key gets the first answer's booking, even when two
  -- arrive at once (the lock makes the second wait for the first).
  if p_idempotency_key is not null then
    perform pg_advisory_xact_lock(hashtextextended('booking-key:' || p_driver::text || ':' || p_idempotency_key, 0));
    select id into bid from public.bookings where driver_id = p_driver and idempotency_key = p_idempotency_key;
    if found then return jsonb_build_object('booking_id', bid, 'replayed', true); end if;
  end if;

  -- No fees: the price is the parking fee, paid to the owner in cash.
  if fee is null or total is null or fee < 0 or service <> 0 or tax <> 0 or total <> fee then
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

  select split_part(coalesce(nullif(btrim(full_name), ''), 'the owner'), ' ', 1) into owner_name from public.profiles where id = prop.host_id;
  owner_name := coalesce(owner_name, 'the owner');
  starts := to_char(p_starts at time zone 'Asia/Kolkata', 'DD Mon, HH12:MI AM');

  if prop.instant_book then
    -- The rush line decides who gets the time (turn check, first free space),
    -- then the booking is confirmed at once: there is nothing to pay now.
    r := public.booking_hold_create(p_driver, p_property, p_vehicle, p_starts, p_ends, p_ticket, jsonb_build_object(
      'parking_fee_paise', fee, 'service_fee_paise', 0, 'tax_paise', 0, 'total_paise', fee,
      'commission_paise', 0, 'host_payout_paise', fee,
      'breakdown', coalesce(p_price -> 'breakdown', '{}'::jsonb)));
    if r ? 'error' then
      if r ->> 'error' = 'taken' then
        r := r || jsonb_build_object('blocker', public.booking_blocker(p_property, p_starts, p_ends + make_interval(mins => prop.buffer_minutes)));
      end if;
      return r;
    end if;
    bid := (r ->> 'booking_id')::uuid;
    update public.bookings set status = 'confirmed', hold_expires_at = null where id = bid;
    update public.booking_queue_tickets set status = 'done', updated_at = now() where booking_id = bid and status = 'holding';
    insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key) values
      (p_driver, 'booking', 'Booking confirmed',
       'Pay ' || owner_name || ' ' || public.format_inr(fee) || ' in cash when you arrive. The exact address and entry steps are in your booking.',
       '/bookings/' || bid, bid, 'confirmed:driver:' || bid),
      (prop.host_id, 'booking', 'New booking',
       'A driver booked your space for ' || starts || '. Collect ' || public.format_inr(fee) || ' in cash when they arrive.',
       '/host/bookings/' || bid, bid, 'confirmed:host:' || bid)
    on conflict (dedupe_key) do nothing;
  else
    -- Request to book: the owner answers within owner_answer_minutes. Requests
    -- on this space that ran out free their time first. First fitting space
    -- that is free; the exclusion constraint decides a race.
    for sp in
      select id from public.bookings
       where property_id = p_property and status = 'pending_approval' and (hold_expires_at <= now() or starts_at <= now())
       for update skip locked
    loop
      perform public.booking_request_close(sp.id, 'expired', null, null);
    end loop;
    answer_by := least(now() + make_interval(mins => public.config_int('owner_answer_minutes', 15)), p_starts);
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
          p_starts, p_ends, prop.buffer_minutes, 'pending_approval', answer_by, true,
          fee, 0, 0, fee, 0, fee,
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
    insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key) values
      (p_driver, 'booking', 'Request sent to ' || owner_name,
       'They have until ' || to_char(answer_by at time zone 'Asia/Kolkata', 'HH12:MI AM')
         || ' to accept. You pay nothing now: if they accept, you pay them ' || public.format_inr(fee) || ' in cash when you arrive.',
       '/bookings/' || bid, bid, 'requested:driver:' || bid),
      (prop.host_id, 'booking', 'New booking request',
       'A driver wants to park on ' || starts || '. Accept or decline by '
         || to_char(answer_by at time zone 'Asia/Kolkata', 'HH12:MI AM') || '. They pay you ' || public.format_inr(fee) || ' in cash when they arrive.',
       '/host/bookings/' || bid, bid, 'requested:host:' || bid)
    on conflict (dedupe_key) do nothing;
  end if;

  update public.bookings set idempotency_key = p_idempotency_key, terms_version = p_terms_version where id = bid;
  return jsonb_build_object('booking_id', bid);
end $$;

-- ---------------------------------------------------------------------------
-- Internal: end a request the owner declined (p_why 'declined') or didn't
-- answer in time ('expired'). The time is free again; nothing was paid.
-- Returns { booking_id, outcome: declined | expired | unchanged }.
-- ---------------------------------------------------------------------------
create or replace function public.booking_request_close(p_booking uuid, p_why text, p_actor uuid, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  b public.bookings;
  who text;
begin
  if p_why not in ('declined', 'expired') then
    raise exception 'bad reason %', p_why using errcode = '22023';
  end if;
  select * into b from public.bookings where id = p_booking for update;
  if not found or b.status <> 'pending_approval' then
    return jsonb_build_object('booking_id', p_booking, 'outcome', 'unchanged');
  end if;

  if p_why = 'declined' then
    update public.bookings
       set status = 'cancelled', cancelled_by = 'host', hold_expires_at = null,
           cancel_reason = left(coalesce(nullif(btrim(p_reason), ''), 'Owner declined the request'), 500)
     where id = b.id;
  else
    update public.bookings set status = 'expired', hold_expires_at = null where id = b.id;
  end if;

  select split_part(coalesce(nullif(btrim(full_name), ''), 'The owner'), ' ', 1) into who from public.profiles where id = b.host_id;
  insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
  values (b.driver_id, 'booking',
          case p_why when 'declined' then coalesce(who, 'The owner') || ' declined your request'
                     else 'No answer from ' || coalesce(who, 'the owner') end,
          'You haven''t paid anything. Try another space nearby.',
          '/bookings/' || b.id, b.id, 'request-' || p_why || ':driver:' || b.id)
  on conflict (dedupe_key) do nothing;
  if p_why = 'expired' then
    insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
    values (b.host_id, 'booking', 'Booking request expired',
            'You didn''t answer in time, so the time is free again.',
            '/host/bookings/' || b.id, b.id, 'request-expired:host:' || b.id)
    on conflict (dedupe_key) do nothing;
  end if;

  return jsonb_build_object('booking_id', b.id, 'outcome', p_why);
end $$;

-- ---------------------------------------------------------------------------
-- The owner accepts or declines a request on one of their spaces.
-- Returns { booking_id, outcome: confirmed | declined }
--      or { error: not_pending (+ status) | expired }.
-- ---------------------------------------------------------------------------
create or replace function public.owner_booking_answer(p_booking uuid, p_host uuid, p_accept boolean, p_reason text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  b public.bookings;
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

  update public.bookings set status = 'confirmed', hold_expires_at = null where id = b.id;
  select split_part(coalesce(nullif(btrim(full_name), ''), 'The owner'), ' ', 1) into who from public.profiles where id = b.host_id;
  insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
  values (b.driver_id, 'booking', coalesce(who, 'The owner') || ' accepted. You''re booked',
          'Pay ' || coalesce(who, 'the owner') || ' ' || public.format_inr(b.total_paise)
            || ' in cash when you arrive. The exact address and entry steps are now in your booking.',
          '/bookings/' || b.id, b.id, 'confirmed:driver:' || b.id)
  on conflict (dedupe_key) do nothing;
  return jsonb_build_object('booking_id', b.id, 'outcome', 'confirmed');
end $$;

-- ---------------------------------------------------------------------------
-- The driver cancels a request or a confirmed booking before it starts. Free:
-- nothing was paid. The owner is told.
-- Returns { booking_id } or { error: not_cancellable }.
-- ---------------------------------------------------------------------------
create or replace function public.booking_cancel_by_driver(p_booking uuid, p_driver uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b public.bookings;
begin
  select * into b from public.bookings where id = p_booking and driver_id = p_driver for update;
  if not found then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  if b.status not in ('pending_approval', 'confirmed') or b.starts_at <= now() then
    return jsonb_build_object('error', 'not_cancellable', 'status', b.status);
  end if;

  update public.bookings
     set status = 'cancelled', cancelled_by = 'driver', cancel_reason = left(nullif(btrim(p_reason), ''), 500), hold_expires_at = null
   where id = b.id;

  insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
  values (b.host_id, 'booking', case when b.status = 'confirmed' then 'Booking cancelled' else 'Booking request withdrawn' end,
          'A driver cancelled their ' || case when b.status = 'confirmed' then 'booking' else 'request' end || ' for '
            || to_char(b.starts_at at time zone 'Asia/Kolkata', 'DD Mon, HH12:MI AM') || '. The time is free again.',
          '/host/bookings/' || b.id, b.id, 'cancelled:host:' || b.id)
  on conflict (dedupe_key) do nothing;
  return jsonb_build_object('booking_id', b.id);
end $$;

-- ---------------------------------------------------------------------------
-- The owner cancels. A request they haven't answered is declined; a
-- confirmed booking that hasn't ended is cancelled. Nothing was paid, so
-- nothing is refunded; the driver is told.
-- Returns { booking_id, outcome: cancelled | declined } or { error: not_cancellable, status }.
-- ---------------------------------------------------------------------------
create or replace function public.booking_cancel_by_host(p_booking uuid, p_host uuid, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  b public.bookings;
  who text;
begin
  select * into b from public.bookings where id = p_booking and host_id = p_host for update;
  if not found then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  if b.status = 'pending_approval' then
    return public.booking_request_close(b.id, 'declined', p_host, coalesce(nullif(btrim(p_reason), ''), 'Cancelled by the owner'));
  end if;
  if b.status <> 'confirmed' or b.ends_at <= now() then
    return jsonb_build_object('error', 'not_cancellable', 'status', b.status);
  end if;

  update public.bookings
     set status = 'cancelled', cancelled_by = 'host', hold_expires_at = null,
         cancel_reason = left(coalesce(nullif(btrim(p_reason), ''), 'Cancelled by the owner'), 500)
   where id = b.id;
  select split_part(coalesce(nullif(btrim(full_name), ''), 'The owner'), ' ', 1) into who from public.profiles where id = b.host_id;
  insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
  values (b.driver_id, 'booking', coalesce(who, 'The owner') || ' cancelled your booking',
          'Sorry about that. You haven''t paid anything. Try another space nearby.',
          '/bookings/' || b.id, b.id, 'cancelled-by-host:driver:' || b.id)
  on conflict (dedupe_key) do nothing;
  return jsonb_build_object('booking_id', b.id, 'outcome', 'cancelled');
end $$;

-- ---------------------------------------------------------------------------
-- 3. At the space
-- Check in (000013), changed: the owner is told to collect the cash.
-- Returns { booking_id, checked_in_at } or { error: method | not_confirmed | too_early | ended | closed }.
-- ---------------------------------------------------------------------------
create or replace function public.booking_check_in(p_booking uuid, p_driver uuid, p_method text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  b public.bookings;
  opens timestamptz;
  deadline timestamptz;
  driver_name text;
  amount int;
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

  select split_part(coalesce(nullif(btrim(full_name), ''), 'Your driver'), ' ', 1) into driver_name from public.profiles where id = b.driver_id;
  amount := (public.booking_cash_json(b.id) ->> 'amount_paise')::int;
  insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
  values (b.host_id, 'cash', 'Driver arrived: collect ' || public.format_inr(amount) || ' cash',
          coalesce(driver_name, 'Your driver') || ' has parked and is booked until '
            || to_char(b.ends_at at time zone 'Asia/Kolkata', 'HH12:MI AM') || '. Collect ' || public.format_inr(amount)
            || ' in cash, then mark it received.',
          '/host/bookings/' || b.id, b.id, 'checked-in:host:' || b.id)
  on conflict (dedupe_key) do nothing;
  return jsonb_build_object('booking_id', b.id, 'checked_in_at', now());
end $$;

-- The owner checks the driver in (000017), changed: the driver is reminded to pay.
create or replace function public.owner_booking_check_in(p_booking uuid, p_host uuid, p_method text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  b public.bookings;
  r jsonb;
  who text;
begin
  if p_method is null or p_method not in ('otp', 'qr') then
    return jsonb_build_object('error', 'method');
  end if;
  select * into b from public.bookings where id = p_booking and host_id = p_host;
  if not found then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  r := public.booking_check_in(b.id, b.driver_id, p_method);
  if r ? 'error' then
    return r;
  end if;
  select split_part(coalesce(nullif(btrim(full_name), ''), 'the owner'), ' ', 1) into who from public.profiles where id = b.host_id;
  insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
  values (b.driver_id, 'cash', 'You''re checked in',
          'Pay ' || coalesce(who, 'the owner') || ' ' || public.format_inr((public.booking_cash_json(b.id) ->> 'amount_paise')::int)
            || ' in cash now. Your parking runs until ' || to_char(b.ends_at at time zone 'Asia/Kolkata', 'HH12:MI AM') || '.',
          '/bookings/' || b.id || '/active', b.id, 'checked-in:driver:' || b.id)
  on conflict (dedupe_key) do nothing;
  return r;
end $$;

-- ---------------------------------------------------------------------------
-- Extend a parking session: booking_extension_prepare() (000013) checks the
-- time and records the offer, then it is applied straight away. The driver
-- pays the extra to the owner in cash; the owner is told how much more.
-- Returns { ok: true, extension_id, ends_at }, prepare's { ok: false, reason, ... }
-- or { error: not_active | invalid }.
-- ---------------------------------------------------------------------------
create or replace function public.booking_extend(
  p_booking uuid, p_driver uuid, p_new_ends timestamptz, p_extra_parking_paise int, p_extra_total_paise int)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  r jsonb;
  b public.bookings;
  e public.booking_extensions;
  driver_name text;
begin
  r := public.booking_extension_prepare(p_booking, p_driver, p_new_ends, p_extra_parking_paise, p_extra_total_paise);
  if r ? 'error' or not coalesce((r ->> 'ok')::boolean, false) then
    return r;
  end if;
  select * into b from public.bookings where id = p_booking for update;
  select * into e from public.booking_extensions where id = (r ->> 'extension_id')::uuid for update;
  begin
    update public.bookings set ends_at = e.requested_ends_at where id = b.id;
    update public.booking_extensions set status = 'approved' where id = e.id;
  exception when exclusion_violation then
    update public.booking_extensions set status = 'rejected' where id = e.id;
    return jsonb_build_object('ok', false, 'reason', 'unavailable', 'latest_possible_end', r -> 'latest_possible_end');
  end;

  select split_part(coalesce(nullif(btrim(full_name), ''), 'Your driver'), ' ', 1) into driver_name from public.profiles where id = b.driver_id;
  insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
  values (b.host_id, 'cash', 'Parking extended: collect ' || public.format_inr(e.extra_total_paise) || ' more',
          coalesce(driver_name, 'Your driver') || ' is now staying until '
            || to_char(e.requested_ends_at at time zone 'Asia/Kolkata', 'HH12:MI AM') || '. Collect '
            || public.format_inr(e.extra_total_paise) || ' more in cash.',
          '/host/bookings/' || b.id, b.id, 'extended:host:' || e.id)
  on conflict (dedupe_key) do nothing;
  return jsonb_build_object('ok', true, 'extension_id', e.id, 'ends_at', e.requested_ends_at);
end $$;

-- ---------------------------------------------------------------------------
-- The owner marks the driver's cash. Received: the driver sees it, and an
-- open "not received" report is settled. Not received (only while due):
-- opens a 'cash_not_received' dispute for the admin space and tells the
-- driver. A "not received" can still become received later.
-- Returns { booking_id, cash } or { error: not_arrived | already | reported | none }.
-- ---------------------------------------------------------------------------
create or replace function public.owner_booking_cash(p_booking uuid, p_host uuid, p_received boolean, p_note text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  b public.bookings;
  who text;
  amount int;
  note text := left(nullif(btrim(coalesce(p_note, '')), ''), 1000);
begin
  select * into b from public.bookings where id = p_booking and host_id = p_host for update;
  if not found then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  if b.status in ('cancelled', 'expired', 'no_show', 'refund_pending', 'refunded', 'payment_pending') then
    return jsonb_build_object('error', 'none', 'status', b.status);
  end if;
  if b.status not in ('checked_in', 'active', 'extension_requested', 'overstayed', 'completed', 'disputed') then
    return jsonb_build_object('error', 'not_arrived', 'status', b.status);
  end if;
  amount := (public.booking_cash_json(b.id) ->> 'amount_paise')::int;
  select split_part(coalesce(nullif(btrim(full_name), ''), 'The owner'), ' ', 1) into who from public.profiles where id = b.host_id;
  who := coalesce(who, 'The owner');

  if p_received then
    if b.cash_status = 'received' then
      return jsonb_build_object('error', 'already');
    end if;
    update public.bookings set cash_status = 'received', cash_received_at = now() where id = b.id;
    update public.disputes
       set status = 'resolved', resolution = 'The owner marked the cash as received.', resolved_at = now()
     where booking_id = b.id and reason = 'cash_not_received' and status in ('open', 'investigating');
    insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
    values (b.driver_id, 'cash', 'Cash received',
            who || ' marked your ' || public.format_inr(amount) || ' cash as received. Thanks for parking with ParkFee.',
            '/bookings/' || b.id, b.id, 'cash-received:driver:' || b.id)
    on conflict (dedupe_key) do nothing;
  else
    if b.cash_status = 'received' then
      return jsonb_build_object('error', 'already');
    end if;
    if b.cash_status = 'not_received' then
      return jsonb_build_object('error', 'reported');
    end if;
    update public.bookings set cash_status = 'not_received', cash_reported_at = now() where id = b.id;
    insert into public.disputes (booking_id, raised_by, reason, description)
    values (b.id, p_host, 'cash_not_received',
            'The owner says the ' || public.format_inr(amount) || ' cash for booking ' || b.code || ' was not received.'
              || coalesce(' Note: ' || note, ''));
    insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
    values (b.driver_id, 'cash', who || ' says the cash wasn''t received',
            'If you paid ' || public.format_inr(amount) || ', tell us from the booking (Report a problem). ParkFee support will be in touch.',
            '/bookings/' || b.id, b.id, 'cash-not-received:driver:' || b.id)
    on conflict (dedupe_key) do nothing;
  end if;
  return jsonb_build_object('booking_id', b.id, 'cash', public.booking_cash_json(b.id));
end $$;

-- ---------------------------------------------------------------------------
-- 4. Read models: cash instead of payment and refund fields
-- ---------------------------------------------------------------------------
create or replace function public.driver_booking_json(p_booking uuid, p_driver uuid)
returns jsonb language sql stable security definer set search_path = public, extensions as $$
  select jsonb_build_object(
    'id', b.id,
    'reference', b.code,
    'db_status', b.status,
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
    'parking_fee_paise', b.parking_fee_paise, 'total_paise', b.total_paise,
    'cash', public.booking_cash_json(b.id),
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
      'answer_by', case when b.status = 'pending_approval' then b.hold_expires_at end,
      'parking_fee_paise', b.parking_fee_paise, 'total_paise', b.total_paise,
      'cash', public.booking_cash_json(b.id),
      'cancelled_by', b.cancelled_by, 'cancel_reason', b.cancel_reason,
      'checked_in_at', ps.checked_in_at, 'checked_out_at', ps.checked_out_at, 'created_at', b.created_at) as j
    from public.bookings b
    join public.properties pr on pr.id = b.property_id
    join public.parking_spaces s on s.id = b.space_id
    left join public.profiles dp on dp.id = b.driver_id
    left join public.vehicles v on v.id = b.vehicle_id
    left join public.parking_sessions ps on ps.booking_id = b.id
    where b.host_id = p_host and (p_booking is null or b.id = p_booking)
      and b.status <> 'payment_pending'
    order by b.starts_at desc, b.created_at desc
    limit least(greatest(p_limit, 1), 500)
  ) x;
$$;

-- One booking as the admin pages show it (AdminBooking in shared/admin/types.ts).
create or replace function public.admin_booking_json(p_booking uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', b.id,
    'reference', b.code,
    'listing_id', b.property_id,
    'listing_title', p.title,
    'host_id', b.host_id,
    'host_name', public.admin_display_name(b.host_id),
    'driver_id', b.driver_id,
    'driver_name', public.admin_display_name(b.driver_id),
    'starts_at', b.starts_at,
    'ends_at', b.ends_at,
    'status', b.status,
    'parking_fee_paise', b.parking_fee_paise,
    'total_paise', b.total_paise,
    'cash', public.booking_cash_json(b.id),
    'hold_expires_at', b.hold_expires_at,
    'created_at', b.created_at)
  from public.bookings b join public.properties p on p.id = b.property_id
  where b.id = p_booking;
$$;

create or replace function public.admin_disputes(p_closed boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_require();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', d.id,
        'booking', public.admin_booking_json(d.booking_id),
        'category', d.reason,
        'message', d.description,
        'raised_by', public.admin_display_name(d.raised_by),
        'raised_at', d.created_at,
        'status', d.status,
        'resolution', d.resolution,
        'resolved_at', d.resolved_at
      ) order by d.created_at)
      from public.disputes d
     where (d.status in ('resolved', 'rejected')) = p_closed
  ), '[]'::jsonb);
end $$;

-- Live: requests waiting for a host, people parked, arrivals in the next day
-- and the booking lines.
create or replace function public.admin_live()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  perform public.admin_require();
  return jsonb_build_object(
    'requests', coalesce((select jsonb_agg(public.admin_booking_json(id) order by hold_expires_at)
        from public.bookings where status = 'pending_approval' and hold_expires_at > now()), '[]'::jsonb),
    'parked', coalesce((select jsonb_agg(public.admin_booking_json(id) order by ends_at)
        from public.bookings where status in ('checked_in', 'active', 'extension_requested', 'overstayed')), '[]'::jsonb),
    'upcoming', coalesce((select jsonb_agg(public.admin_booking_json(id) order by starts_at)
        from public.bookings where status = 'confirmed' and starts_at <= now() + interval '24 hours' and ends_at > now()), '[]'::jsonb),
    'lines', coalesce((
      select jsonb_agg(l order by (l->>'waiting')::int desc, (l->>'choosing')::int desc)
        from (
          select jsonb_build_object(
              'parking_id', t.property_id,
              'listing_title', p.title,
              'date', t.day,
              'capacity', public.config_int('rush_capacity', 10),
              'turn_seconds', public.config_int('rush_admit_seconds', 180),
              'hold_seconds', 0,
              'waiting', count(*) filter (where t.status = 'waiting'),
              'choosing', count(*) filter (where t.status = 'admitted'),
              'holding', count(*) filter (where t.status = 'holding'),
              'booked_today', count(*) filter (where t.status = 'done' and t.updated_at::date = today),
              'arrivals', count(*),
              'peak_waiting', count(*) filter (where t.status = 'waiting'),
              'avg_wait_seconds', round(avg(extract(epoch from t.admitted_at - t.created_at)) filter (where t.admitted_at is not null)),
              'holds', '[]'::jsonb,
              'events', '[]'::jsonb
            ) as l
            from public.booking_queue_tickets t
            join public.properties p on p.id = t.property_id
           where t.day >= today and (t.status in ('waiting', 'admitted', 'holding') or t.updated_at > now() - interval '1 hour')
           group by t.property_id, p.title, t.day
        ) x
    ), '[]'::jsonb)
  );
end $$;

-- Act on a dispute: investigate, resolve or close. No refunds: drivers pay
-- hosts in cash, so ParkFee follows up and records the outcome. Whoever
-- raised it is told.
create or replace function public.admin_dispute_action(p_dispute uuid, p_action text, p_note text default null, p_amount_paise int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  d public.disputes;
  b public.bookings;
  note text := nullif(trim(coalesce(p_note, '')), '');
begin
  perform public.admin_require();
  select * into d from public.disputes where id = p_dispute for update;
  if not found then
    raise exception 'Dispute not found' using errcode = 'P0002';
  end if;
  if d.status in ('resolved', 'rejected') then
    raise exception 'This dispute is already closed' using errcode = '23514';
  end if;
  if p_action not in ('investigate', 'resolve', 'reject') then
    raise exception 'action must be investigate, resolve or reject' using errcode = '22023';
  end if;
  if p_action <> 'investigate' and char_length(coalesce(note, '')) < 5 then
    raise exception 'Add a short note for the person who reported it (at least a few words)' using errcode = '23514';
  end if;
  select * into b from public.bookings where id = d.booking_id;

  if p_action = 'investigate' then
    update public.disputes set status = 'investigating', resolution = coalesce(note, resolution) where id = d.id;
  else
    update public.disputes
       set status = case p_action when 'resolve' then 'resolved' else 'rejected' end,
           resolution = note, resolved_by = auth.uid(), resolved_at = now()
     where id = d.id;
    insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
    values (d.raised_by, 'support', 'Update on your report', left(note, 500),
            case when d.raised_by = b.host_id then '/host/bookings/' || d.booking_id else '/bookings/' || d.booking_id end,
            d.booking_id, 'dispute_closed:' || d.id)
    on conflict (dedupe_key) do nothing;
  end if;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'admin.dispute_' || p_action, 'dispute', d.id::text, jsonb_build_object('note', note));
  return jsonb_build_object('dispute_id', d.id);
end $$;

-- ---------------------------------------------------------------------------
-- 5. Payments, refunds, earnings and payouts: gone
-- ---------------------------------------------------------------------------
drop function if exists public.payment_capture(text, text, int, text);
drop function if exists public.payment_fail(text, text, text);
drop function if exists public.payment_prepare_order(uuid, uuid, text, timestamptz);
drop function if exists public.payment_record_order(uuid, text, uuid, text, int);
drop function if exists public.payment_order_owner(text);
drop function if exists public.refund_open(uuid, int, text, uuid);
drop function if exists public.refund_mark(uuid, text, text, text);
drop function if exists public.refunds_unsent(interval);
drop function if exists public.refund_due_paise(text, timestamptz, int, int, timestamptz);
drop function if exists public.webhook_event_claim(text, text, text, jsonb);
drop function if exists public.webhook_event_done(text, text);
drop function if exists public.booking_payment_status(uuid);
drop function if exists public.host_earnings_release(uuid);
drop function if exists public.owner_earnings_json(uuid);
drop function if exists public.owner_payout_request(uuid);
drop function if exists public.payout_mark(uuid, text, text);
drop function if exists public.admin_refund(uuid, int, text);
drop function if exists public.admin_payouts(timestamptz);

-- Server-only.
do $$
declare f text;
begin
  foreach f in array array[
    'public.booking_cash_json(uuid)',
    'public.driver_booking_create(uuid, uuid, uuid, timestamptz, timestamptz, uuid, jsonb, text, text)',
    'public.booking_request_close(uuid, text, uuid, text)',
    'public.owner_booking_answer(uuid, uuid, boolean, text)',
    'public.booking_cancel_by_driver(uuid, uuid, text)',
    'public.booking_cancel_by_host(uuid, uuid, text)',
    'public.booking_check_in(uuid, uuid, text)',
    'public.owner_booking_check_in(uuid, uuid, text)',
    'public.booking_extend(uuid, uuid, timestamptz, int, int)',
    'public.owner_booking_cash(uuid, uuid, boolean, text)',
    'public.driver_booking_json(uuid, uuid)',
    'public.owner_bookings_json(uuid, uuid, int)',
    'public.admin_booking_json(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  -- Admin read models and actions: signed-in users may call them; each checks the admin role.
  foreach f in array array['public.admin_disputes(boolean)', 'public.admin_live()', 'public.admin_dispute_action(uuid, text, text, int)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
