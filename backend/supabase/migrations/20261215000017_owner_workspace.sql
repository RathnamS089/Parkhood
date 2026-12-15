-- The owner app (apps/parkfee-owner) on the shared backend.
--
-- * hosts: the owner profile the owner app keeps (a short bio, a note about
--   the property, the "I'm allowed to rent this out" confirmation) and its
--   defaults for new spaces (hourly price, weekly hours).
-- * properties.owner_form: what the owner app last saved for the few fields
--   that have no exact column (vehicle types such as EV, its facility labels,
--   the weekly hours as typed). The server only uses it while it still
--   matches the real columns, so an edit made in Host mode of the ParkFee app
--   always wins.
-- * The owner's side of a stay: owner_booking_check_in() once the owner has
--   checked the driver's code (the server checks the code, see
--   backend/lib/bookings/access-codes.ts), owner_booking_depart() when the car
--   has left, and booking_cancel_by_host(): the owner cancels, the driver
--   gets everything back (fees included) and the owner earns nothing.
-- * notifications joins the supabase_realtime publication, so the owner app
--   refreshes when something happens (it subscribes with the owner's own
--   session; RLS limits it to their rows).
--
-- Run after 20261214000016_owner_answer_payouts.sql. Safe to re-run:
-- columns "if not exists", functions "create or replace". The new functions
-- are server-only (service role).

do $$
begin
  if to_regprocedure('public.booking_check_in(uuid, uuid, text)') is null
     or to_regprocedure('public.booking_request_close(uuid, text, uuid, text)') is null then
    raise exception 'Run 20261211000013_driver_bookings.sql and 20261214000016_owner_answer_payouts.sql first.';
  end if;
end $$;

alter table public.hosts add column if not exists bio text check (char_length(bio) <= 500);
alter table public.hosts add column if not exists property_note text check (char_length(property_note) <= 300);
alter table public.hosts add column if not exists permission_confirmed boolean not null default false;
alter table public.hosts add column if not exists default_hourly_paise int check (default_hourly_paise between 500 and 100000);
alter table public.hosts add column if not exists default_availability jsonb;

alter table public.properties add column if not exists owner_form jsonb;

-- ---------------------------------------------------------------------------
-- The owner confirms the driver has arrived, after the server checked the
-- driver's code or QR (p_method: otp | qr). Same rules as the driver's own
-- check-in (booking_check_in, 000013): confirmed bookings only, from 30
-- minutes before the start to 10 minutes after. The driver is told.
-- Returns booking_check_in's result: { booking_id, checked_in_at } or { error }.
-- ---------------------------------------------------------------------------
create or replace function public.owner_booking_check_in(p_booking uuid, p_host uuid, p_method text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  b public.bookings;
  r jsonb;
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
  insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
  values (b.driver_id, 'booking', 'You''re checked in',
          'The owner confirmed you''ve arrived. Your parking runs until '
            || to_char(b.ends_at at time zone 'Asia/Kolkata', 'HH12:MI AM') || '.',
          '/bookings/' || b.id || '/active', b.id, 'checked-in:driver:' || b.id)
  on conflict (dedupe_key) do nothing;
  return r;
end $$;

-- ---------------------------------------------------------------------------
-- The owner confirms the car has left. Checks the stay out the same way as
-- the driver's check-out (booking_check_out, 000013: overstay after the grace
-- period is recorded on the session) and marks it confirmed by the host.
-- Returns booking_check_out's result or { error: not_active }.
-- ---------------------------------------------------------------------------
create or replace function public.owner_booking_depart(p_booking uuid, p_host uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  b public.bookings;
  r jsonb;
  charge int;
begin
  select * into b from public.bookings where id = p_booking and host_id = p_host;
  if not found then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  r := public.booking_check_out(b.id, b.driver_id);
  if r ? 'error' then
    return r;
  end if;
  update public.parking_sessions set checkout_confirmed_by_host_at = now(), updated_at = now() where booking_id = b.id;
  charge := coalesce((r ->> 'overstay_paise')::int, 0);
  insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
  values (b.driver_id, 'booking', 'Checked out',
          case when charge > 0
               then 'The owner confirmed you''ve left, ' || (r ->> 'overstay_minutes') || ' minutes after your booking ended. An overstay of ₹'
                    || to_char(charge / 100.0, 'FM999999990.00') || ' is on your bill.'
               else 'The owner confirmed you''ve left. Thanks for parking with ParkFee.' end,
          '/bookings/' || b.id, b.id, 'checked-out:driver:' || b.id)
  on conflict (dedupe_key) do nothing;
  return r;
end $$;

-- ---------------------------------------------------------------------------
-- The owner cancels a booking on one of their spaces. A request they haven't
-- answered is declined (booking_request_close). A confirmed booking that
-- hasn't ended is cancelled: the driver gets a full refund of what they paid
-- (fees included), the owner's earning for it is reversed, and the driver is
-- told. A booking the driver is paying for right now can't be cancelled.
-- Returns { booking_id, outcome: cancelled | declined, refund_id,
-- refund_paise, provider_payment_id } or { error: paying | not_cancellable, status }.
-- ---------------------------------------------------------------------------
create or replace function public.booking_cancel_by_host(p_booking uuid, p_host uuid, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  b public.bookings;
  p public.payments;
  rid uuid;
  who text;
  amount text;
begin
  select * into b from public.bookings where id = p_booking and host_id = p_host for update;
  if not found then
    raise exception 'booking not found' using errcode = 'P0002';
  end if;
  if b.status = 'pending_approval' then
    return public.booking_request_close(b.id, 'declined', p_host, coalesce(nullif(btrim(p_reason), ''), 'Cancelled by the owner'));
  end if;
  if b.status = 'payment_pending' then
    return jsonb_build_object('error', 'paying', 'status', b.status);
  end if;
  if b.status <> 'confirmed' or b.ends_at <= now() then
    return jsonb_build_object('error', 'not_cancellable', 'status', b.status);
  end if;

  select * into p from public.payments
   where booking_id = b.id and purpose = 'booking' and status = 'captured'
   order by verified_at desc nulls last limit 1;

  update public.bookings
     set status = 'cancelled', cancelled_by = 'host', hold_expires_at = null,
         cancel_reason = left(coalesce(nullif(btrim(p_reason), ''), 'Cancelled by the owner'), 500)
   where id = b.id;
  -- The owner earns nothing on a stay they cancelled.
  update public.host_earnings set gross_paise = 0, commission_paise = 0, adjustments_paise = 0, net_paise = 0, status = 'reversed'
   where booking_id = b.id and status in ('pending', 'eligible');

  if p.id is not null then
    rid := public.refund_open(p.id, b.total_paise, 'Cancelled by the owner', p_host);
  end if;
  select split_part(coalesce(nullif(btrim(full_name), ''), 'The owner'), ' ', 1) into who from public.profiles where id = b.host_id;
  amount := '₹' || to_char(b.total_paise / 100.0, 'FM999999990.00');
  insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
  values (b.driver_id, 'booking', coalesce(who, 'The owner') || ' cancelled your booking',
          case when rid is not null then 'Sorry about that. Your full ' || amount || ' is being refunded. Banks usually take 5 to 7 working days.'
               else 'Sorry about that. Nothing was charged.' end,
          '/bookings/' || b.id, b.id, 'cancelled-by-host:driver:' || b.id)
  on conflict (dedupe_key) do nothing;

  return jsonb_build_object('booking_id', b.id, 'outcome', 'cancelled', 'refund_id', rid,
    'refund_paise', case when rid is null then 0 else b.total_paise end, 'provider_payment_id', p.provider_payment_id);
end $$;

-- Server-only.
do $$
declare f text;
begin
  foreach f in array array[
    'public.owner_booking_check_in(uuid, uuid, text)',
    'public.owner_booking_depart(uuid, uuid)',
    'public.booking_cancel_by_host(uuid, uuid, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- Live updates for the owner app. Supabase creates the publication; plain
-- Postgres (the DB tests) doesn't have it.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;

notify pgrst, 'reload schema';
