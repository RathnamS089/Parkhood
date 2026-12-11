-- Razorpay payments for bookings (Phase 4): order bookkeeping, idempotent
-- capture (from the checkout verify call or the webhook, whichever is first),
-- failures, driver cancellation with refunds, and webhook de-duplication.
--
-- Safe to re-run: functions only (create or replace), no table changes.
-- Every function here is called by the server with the service role after it
-- has authenticated the driver or verified a Razorpay signature, so execute is
-- revoked from anon and authenticated.

-- ---------------------------------------------------------------------------
-- Refund owed when a driver cancels at p_at. Mirrors refundFor() in
-- src/driver/lib/rules.ts and POLICIES in src/driver/lib/labels.ts:
--   flexible: full refund ≥ 1 h before start, then 50% of the parking fee
--   moderate: full refund ≥ 6 h before start, then 50% of the parking fee
--   strict:   full refund ≥ 24 h before start, then nothing
-- A full refund includes the platform fee and GST; a late refund doesn't.
-- Nothing is refunded once the booking has started.
-- ---------------------------------------------------------------------------
create or replace function public.refund_due_paise(
  p_policy text, p_starts_at timestamptz, p_total_paise int, p_parking_fee_paise int, p_at timestamptz)
returns int language sql immutable as $$
  select case
    when extract(epoch from (p_starts_at - p_at)) / 3600.0
         >= case p_policy when 'flexible' then 1 when 'strict' then 24 else 6 end
      then p_total_paise
    when p_starts_at > p_at
      then round(p_parking_fee_paise * (case p_policy when 'strict' then 0 else 50 end) / 100.0)::int
    else 0
  end;
$$;

-- Payment status as the driver app reports it (contract: payment_status).
create or replace function public.booking_payment_status(p_booking uuid)
returns text language sql stable security definer set search_path = public as $$
  with p as (
    select * from public.payments
     where booking_id = p_booking and purpose = 'booking'
     order by case status when 'captured' then 0 when 'partially_refunded' then 0 when 'refunded' then 0
                          when 'authorized' then 1 when 'created' then 2 else 3 end, created_at desc
     limit 1
  ), r as (
    select coalesce(sum(amount_paise) filter (where status <> 'failed'), 0) as refunded,
           bool_or(status = 'pending') as pending
      from public.refunds where booking_id = p_booking
  )
  select case
    when (select count(*) from p) = 0 then 'not_started'
    when (select pending from r) then 'refund_pending'
    when (select status from p) = 'refunded' then 'refunded'
    when (select status from p) = 'partially_refunded' then 'partially_refunded'
    when (select status from p) = 'captured' then 'captured'
    when (select status from p) = 'authorized' then 'authorized'
    when (select status from p) = 'failed' then 'failed'
    else 'pending'
  end;
$$;

-- ---------------------------------------------------------------------------
-- 1. Before creating a Razorpay order: check the booking can be paid and say
--    how much. The amount always comes from the stored booking (or the stored
--    extension), never from the browser. Returns an existing open order for
--    the same amount so repeated taps don't open several orders.
-- ---------------------------------------------------------------------------
create or replace function public.payment_prepare_order(
  p_booking uuid, p_driver uuid, p_purpose text, p_extension_ends_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b public.bookings;
  e public.booking_extensions;
  open_order text;
begin
  select * into b from public.bookings where id = p_booking and driver_id = p_driver;
  if not found then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;

  if p_purpose = 'booking' then
    if b.status <> 'payment_pending' then
      return jsonb_build_object('error', 'not_payable');
    end if;
    if b.hold_expires_at is not null and b.hold_expires_at <= now() then
      return jsonb_build_object('error', 'hold_expired');
    end if;
    select provider_order_id into open_order from public.payments
     where booking_id = b.id and purpose = 'booking' and status in ('created', 'failed')
       and amount_paise = b.total_paise
     order by created_at desc limit 1;
    return jsonb_build_object(
      'amount_paise', b.total_paise, 'purpose', 'booking', 'booking_code', b.code,
      'extension_id', null, 'open_order_id', open_order, 'hold_expires_at', b.hold_expires_at);
  elsif p_purpose = 'extension' then
    if b.status not in ('checked_in', 'active', 'extension_requested', 'overstayed') then
      return jsonb_build_object('error', 'not_active');
    end if;
    select * into e from public.booking_extensions
     where booking_id = b.id and status = 'payment_pending'
       and (p_extension_ends_at is null or requested_ends_at = p_extension_ends_at)
     order by created_at desc limit 1;
    if not found or e.extra_total_paise < 100 then
      return jsonb_build_object('error', 'no_extension');
    end if;
    select provider_order_id into open_order from public.payments
     where extension_id = e.id and status in ('created', 'failed') and amount_paise = e.extra_total_paise
     order by created_at desc limit 1;
    return jsonb_build_object(
      'amount_paise', e.extra_total_paise, 'purpose', 'extension', 'booking_code', b.code,
      'extension_id', e.id, 'open_order_id', open_order, 'hold_expires_at', null);
  end if;
  raise exception 'unknown purpose %', p_purpose using errcode = '22023';
end $$;

-- 2. Remember the Razorpay order we created.
create or replace function public.payment_record_order(
  p_booking uuid, p_purpose text, p_extension uuid, p_order_id text, p_amount_paise int)
returns uuid language plpgsql security definer set search_path = public as $$
declare pid uuid;
begin
  insert into public.payments (booking_id, extension_id, purpose, provider, provider_order_id, amount_paise)
  values (p_booking, p_extension, p_purpose, 'razorpay', p_order_id, p_amount_paise)
  on conflict (provider_order_id) do nothing
  returning id into pid;
  if pid is null then
    select id into pid from public.payments where provider_order_id = p_order_id;
  end if;
  return pid;
end $$;

-- Who may verify an order: the driver of its booking.
create or replace function public.payment_order_owner(p_order_id text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('booking_id', b.id, 'driver_id', b.driver_id, 'purpose', p.purpose, 'amount_paise', p.amount_paise)
    from public.payments p join public.bookings b on b.id = p.booking_id
   where p.provider_order_id = p_order_id;
$$;

-- Refund row for money we have to give back. Never more than what is left.
create or replace function public.refund_open(
  p_payment uuid, p_amount_paise int, p_reason text, p_initiated_by uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  p public.payments;
  left_paise int;
  rid uuid;
begin
  select * into p from public.payments where id = p_payment for update;
  select p.amount_paise - coalesce(sum(amount_paise) filter (where status <> 'failed'), 0)
    into left_paise from public.refunds where payment_id = p_payment;
  if least(p_amount_paise, left_paise) <= 0 then
    return null;
  end if;
  insert into public.refunds (payment_id, booking_id, amount_paise, reason, status, initiated_by)
  values (p.id, p.booking_id, least(p_amount_paise, left_paise), left(p_reason, 200), 'pending', p_initiated_by)
  returning id into rid;
  return rid;
end $$;

-- ---------------------------------------------------------------------------
-- 3. A payment was captured (signature-verified checkout or signed webhook).
--    Idempotent: the second call for the same payment returns 'already'.
--    Outcomes:
--      confirmed     booking was payment_pending → confirmed, host earnings created
--      extended      extension applied (the exclusion constraint re-checks the slot)
--      already       this payment was processed before
--      refund_due    money arrived but the booking/extension can't take it any
--                    more (hold expired, cancelled, slot taken): a full refund row
--                    is opened and the server refunds it
--      duplicate     a second payment on an order that was already paid
--      unknown_order not one of our orders (e.g. a demo-mode order)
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
    if b.status = 'payment_pending' then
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
         '/host/bookings', b.id, 'confirmed:host:' || b.id)
      on conflict (dedupe_key) do nothing;
      outcome := 'confirmed';
    else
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

-- 4. A payment attempt failed. The order stays open: Checkout lets the driver
--    retry within the same order, and a later capture overrides this.
create or replace function public.payment_fail(p_order_id text, p_payment_id text, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.payments;
begin
  select * into p from public.payments where provider_order_id = p_order_id for update;
  if not found then
    return jsonb_build_object('outcome', 'unknown_order');
  end if;
  if p.status in ('created', 'failed') then
    update public.payments
       set status = 'failed', failure_reason = left(coalesce(p_reason, 'failed') || ' (' || coalesce(p_payment_id, '?') || ')', 300)
     where id = p.id;
    return jsonb_build_object('outcome', 'failed', 'booking_id', p.booking_id);
  end if;
  return jsonb_build_object('outcome', 'ignored', 'booking_id', p.booking_id);
end $$;

-- ---------------------------------------------------------------------------
-- 5. Driver cancels. Refund per the booking's policy snapshot (see
--    refund_due_paise), host earnings shrink to what the host keeps, and a
--    refund row is opened for the server to send to Razorpay.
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
    due := public.refund_due_paise(b.cancellation_policy, b.starts_at, b.total_paise, b.parking_fee_paise, now());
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

  if b.status = 'confirmed' then
    insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
    values (b.host_id, 'booking', 'Booking cancelled',
            'A driver cancelled their booking for ' || to_char(b.starts_at at time zone 'Asia/Kolkata', 'DD Mon, HH12:MI AM') || '.',
            '/host/bookings', b.id, 'cancelled:host:' || b.id)
    on conflict (dedupe_key) do nothing;
  end if;

  return jsonb_build_object('booking_id', b.id, 'refund_id', rid, 'refund_paise', case when rid is null then 0 else due end,
    'provider_payment_id', p.provider_payment_id);
end $$;

-- 6. Record what Razorpay said about a refund (after creating it, or from the
--    refund.processed / refund.failed webhook). Finds the row by our id, by
--    Razorpay's refund id, or by the receipt we sent (our id without dashes).
create or replace function public.refund_mark(
  p_refund uuid, p_provider_refund_id text, p_status text, p_receipt text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.refunds;
  p public.payments;
  refunded int;
begin
  if p_status not in ('pending', 'processed', 'failed') then
    raise exception 'bad refund status %', p_status using errcode = '22023';
  end if;
  select * into r from public.refunds
   where (p_refund is not null and id = p_refund)
      or (p_provider_refund_id is not null and provider_refund_id = p_provider_refund_id)
      or (p_receipt is not null and replace(id::text, '-', '') = p_receipt)
   limit 1 for update;
  if not found then
    return jsonb_build_object('outcome', 'unknown_refund');
  end if;
  -- processed is final; don't let a late "pending" or a retried create undo it.
  update public.refunds
     set provider_refund_id = coalesce(provider_refund_id, p_provider_refund_id),
         status = case when r.status = 'processed' then 'processed' else p_status end,
         updated_at = now()
   where id = r.id;

  select * into p from public.payments where id = r.payment_id for update;
  select coalesce(sum(amount_paise) filter (where status <> 'failed'), 0) into refunded
    from public.refunds where payment_id = p.id;
  update public.payments
     set status = case when refunded >= p.amount_paise then 'refunded'
                       when refunded > 0 then 'partially_refunded'
                       else 'captured' end
   where id = p.id and status in ('captured', 'refunded', 'partially_refunded');

  if p_status = 'processed' and r.status <> 'processed' then
    insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
    select b.driver_id, 'payment', 'Refund sent',
           '₹' || to_char(r.amount_paise / 100.0, 'FM999999990.00') || ' is on its way back to your account. Banks usually take 5 to 7 working days.',
           '/bookings/' || b.id, b.id, 'refund:' || r.id
      from public.bookings b where b.id = r.booking_id
    on conflict (dedupe_key) do nothing;
  end if;
  return jsonb_build_object('outcome', 'updated', 'refund_id', r.id, 'booking_id', r.booking_id);
end $$;

-- Refunds that were opened but never reached Razorpay (network error, crash).
create or replace function public.refunds_unsent(p_older_than interval default interval '2 minutes')
returns table (refund_id uuid, provider_payment_id text, amount_paise int, reason text)
language sql stable security definer set search_path = public as $$
  select r.id, p.provider_payment_id, r.amount_paise, r.reason
    from public.refunds r join public.payments p on p.id = r.payment_id
   where r.status = 'pending' and r.provider_refund_id is null and p.provider_payment_id is not null
     and r.created_at < now() - p_older_than
   order by r.created_at
   limit 50;
$$;

-- ---------------------------------------------------------------------------
-- 7. Webhook de-duplication by Razorpay's x-razorpay-event-id. Returns true
--    when this delivery should be processed: a new event, or one whose earlier
--    delivery failed. A processed event returns false.
-- ---------------------------------------------------------------------------
create or replace function public.webhook_event_claim(p_event_id text, p_provider text, p_type text, p_payload jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
declare claimed text;
begin
  insert into public.payment_webhook_events (event_id, provider, event_type, payload)
  values (p_event_id, p_provider, p_type, p_payload)
  on conflict (event_id) do update set error = null
    where public.payment_webhook_events.processed_at is null
  returning event_id into claimed;
  return claimed is not null;
end $$;

create or replace function public.webhook_event_done(p_event_id text, p_error text default null)
returns void language sql security definer set search_path = public as $$
  update public.payment_webhook_events
     set processed_at = case when p_error is null then now() else null end,
         error = left(p_error, 500)
   where event_id = p_event_id;
$$;

-- ---------------------------------------------------------------------------
-- 8. One booking in the shape the driver app reads (docs/driver-api-contract.md).
--    The server maps a few fields (photo URLs, policy text, vehicle type).
--    Access details only for the driver's own confirmed/active/completed/disputed booking.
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
    'public.booking_payment_status(uuid)',
    'public.payment_prepare_order(uuid, uuid, text, timestamptz)',
    'public.payment_record_order(uuid, text, uuid, text, int)',
    'public.payment_order_owner(text)',
    'public.refund_open(uuid, int, text, uuid)',
    'public.payment_capture(text, text, int, text)',
    'public.payment_fail(text, text, text)',
    'public.booking_cancel_by_driver(uuid, uuid, text)',
    'public.refund_mark(uuid, text, text, text)',
    'public.refunds_unsent(interval)',
    'public.webhook_event_claim(text, text, text, jsonb)',
    'public.webhook_event_done(text, text)',
    'public.driver_booking_json(uuid, uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
