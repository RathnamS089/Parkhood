-- Booking rush (shared mode): a BookMyShow-style waiting room in front of busy
-- spaces, short payment holds, and live slot status for the timeline.
--
-- * The line: one ticket per driver, space and IST day. At most `rush_capacity`
--   drivers are "inside" (choosing a time or holding one); the rest wait in
--   arrival order and are let in automatically as others finish. Every change
--   to a room takes a transaction-level advisory lock on that room, so two
--   requests can't both take the last place inside.
-- * The hold: booking_hold_create() inserts a payment_pending booking with
--   hold_expires_at. The bookings_no_overlap exclusion constraint (000003)
--   decides races: of two overlapping holds on a space, exactly one insert
--   succeeds and the other gets 23P01 and tries the next space or is refused.
--   Payment confirms it (payment_capture in 000010); a lapsed hold is expired
--   lazily here and by rush_sweep_all() from a cron.
--
-- Safe to re-run: config rows on conflict do nothing, table/index if not exists,
-- functions create or replace.

insert into public.platform_config (key, value, description) values
  ('rush_capacity', '10', 'Drivers choosing a time at once for one space and day; the rest wait in line'),
  ('rush_admit_seconds', '180', 'Time a driver gets to start a hold once let in from the line'),
  ('rush_ghost_seconds', '45', 'A waiting driver whose page stops checking in this long loses their place')
on conflict (key) do nothing;

create table if not exists public.booking_queue_tickets (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  day date not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  seq bigint generated always as identity,
  status text not null default 'waiting'
    check (status in ('waiting', 'admitted', 'holding', 'done', 'left', 'expired')),
  admitted_at timestamptz,
  admit_expires_at timestamptz,
  booking_id uuid references public.bookings (id) on delete set null,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists booking_queue_one_live
  on public.booking_queue_tickets (property_id, day, user_id) where status in ('waiting', 'admitted', 'holding');
create index if not exists booking_queue_room_idx on public.booking_queue_tickets (property_id, day, status, seq);
alter table public.booking_queue_tickets enable row level security;
drop policy if exists booking_queue_own on public.booking_queue_tickets;
create policy booking_queue_own on public.booking_queue_tickets for select to authenticated using (user_id = auth.uid());
revoke insert, update, delete on public.booking_queue_tickets from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Internal: lock a room for the rest of the transaction.
-- ---------------------------------------------------------------------------
create or replace function public.rush_lock(p_property uuid, p_day date)
returns void language sql volatile security definer set search_path = public as $$
  select pg_advisory_xact_lock(hashtextextended('rush:' || p_property::text || ':' || p_day::text, 0));
$$;

-- ---------------------------------------------------------------------------
-- Internal: expire lapsed holds and turns, drop drivers who left the page,
-- and let the next drivers in. Call with the room lock held.
-- ---------------------------------------------------------------------------
create or replace function public.rush_room_sweep(p_property uuid, p_day date)
returns void language plpgsql volatile security definer set search_path = public as $$
declare
  cap int := public.config_int('rush_capacity', 10);
  admit_s int := public.config_int('rush_admit_seconds', 180);
  ghost_s int := public.config_int('rush_ghost_seconds', 45);
  inside int;
begin
  -- Holds that ran out go back on sale.
  update public.bookings set status = 'expired'
   where property_id = p_property and status = 'payment_pending' and hold_expires_at <= now();
  -- Holding drivers whose hold was paid, released or ran out are done.
  update public.booking_queue_tickets t
     set status = case when b.status = 'payment_pending' then t.status
                       when public.booking_is_blocking(b.status) or b.status in ('completed', 'no_show') then 'done'
                       else 'expired' end,
         updated_at = now()
    from public.bookings b
   where t.property_id = p_property and t.day = p_day and t.status = 'holding' and b.id = t.booking_id
     and b.status <> 'payment_pending';
  update public.booking_queue_tickets set status = 'expired', updated_at = now()
   where property_id = p_property and day = p_day and status = 'holding' and booking_id is null;
  -- Turns that ran out without a hold.
  update public.booking_queue_tickets set status = 'expired', updated_at = now()
   where property_id = p_property and day = p_day and status = 'admitted' and admit_expires_at <= now();
  -- Waiting drivers who closed the page.
  update public.booking_queue_tickets set status = 'left', updated_at = now()
   where property_id = p_property and day = p_day and status = 'waiting' and last_seen_at < now() - make_interval(secs => ghost_s);
  -- Let the next drivers in, in arrival order.
  select count(*) into inside from public.booking_queue_tickets
   where property_id = p_property and day = p_day and status in ('admitted', 'holding');
  if inside < cap then
    update public.booking_queue_tickets
       set status = 'admitted', admitted_at = now(), admit_expires_at = now() + make_interval(secs => admit_s), updated_at = now()
     where id in (select id from public.booking_queue_tickets
                   where property_id = p_property and day = p_day and status = 'waiting'
                   order by seq limit cap - inside);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Internal: a ticket as the app's TicketView (src/lib/rush/types.ts).
-- ---------------------------------------------------------------------------
create or replace function public.rush_ticket_json(p_ticket uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  t public.booking_queue_tickets;
  cap int := public.config_int('rush_capacity', 10);
  admit_s int := public.config_int('rush_admit_seconds', 180);
  hold_m int := public.config_int('hold_minutes', 10);
  waiting int;
  inside int;
  pos int;
begin
  select * into t from public.booking_queue_tickets where id = p_ticket;
  if not found then return null; end if;
  select count(*) filter (where status = 'waiting'), count(*) filter (where status in ('admitted', 'holding'))
    into waiting, inside
    from public.booking_queue_tickets where property_id = t.property_id and day = t.day and status in ('waiting', 'admitted', 'holding');
  if t.status = 'waiting' then
    select count(*) + 1 into pos from public.booking_queue_tickets
     where property_id = t.property_id and day = t.day and status = 'waiting' and seq < t.seq;
  end if;
  return jsonb_build_object(
    'id', t.id, 'parking_id', t.property_id, 'date', t.day, 'state', t.status, 'position', pos,
    'waiting', waiting, 'shopping', inside, 'capacity', cap,
    -- Rough wait: each place inside frees up about once per half a turn plus a quarter of a hold.
    'eta_seconds', case when pos is null then null else ceil(pos * (admit_s / 2.0 + hold_m * 60 / 4.0) / greatest(cap, 1))::int end,
    'admit_ms_left', case when t.status = 'admitted' then greatest(0, floor(extract(epoch from (t.admit_expires_at - now())) * 1000))::bigint end,
    'admit_expires_at', case when t.status = 'admitted' then t.admit_expires_at end,
    'admit_window_ms', admit_s * 1000,
    'hold_id', t.booking_id, 'demo', false);
end $$;

-- ---------------------------------------------------------------------------
-- Join (or rejoin) the line for a space and IST day, as the signed-in driver.
-- Idempotent: a reload returns the same ticket and keeps the driver's place.
-- ---------------------------------------------------------------------------
create or replace function public.rush_enter(p_property uuid, p_day date)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  tid uuid;
begin
  if uid is null then raise exception 'sign in to join the line' using errcode = '42501'; end if;
  if not exists (select 1 from public.properties where id = p_property and status = 'published') then
    raise exception 'parking not found' using errcode = 'P0002';
  end if;
  perform public.rush_lock(p_property, p_day);
  perform public.rush_room_sweep(p_property, p_day);
  update public.booking_queue_tickets set last_seen_at = now()
   where property_id = p_property and day = p_day and user_id = uid and status in ('waiting', 'admitted', 'holding')
  returning id into tid;
  if tid is null then
    insert into public.booking_queue_tickets (property_id, day, user_id) values (p_property, p_day, uid) returning id into tid;
    perform public.rush_room_sweep(p_property, p_day);
  end if;
  return public.rush_ticket_json(tid);
end $$;

-- Where the caller is in line now (also keeps their place). Null if not theirs.
create or replace function public.rush_ticket(p_ticket uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  t public.booking_queue_tickets;
begin
  select * into t from public.booking_queue_tickets where id = p_ticket and user_id = auth.uid();
  if not found then return null; end if;
  perform public.rush_lock(t.property_id, t.day);
  update public.booking_queue_tickets set last_seen_at = now() where id = t.id;
  perform public.rush_room_sweep(t.property_id, t.day);
  return public.rush_ticket_json(t.id);
end $$;

-- Leave the line, or give up a turn that hasn't started a hold. A hold is
-- kept: it is paid for or released on its own.
create or replace function public.rush_leave(p_ticket uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  t public.booking_queue_tickets;
begin
  select * into t from public.booking_queue_tickets where id = p_ticket and user_id = auth.uid();
  if not found then return null; end if;
  perform public.rush_lock(t.property_id, t.day);
  update public.booking_queue_tickets set status = 'left', updated_at = now()
   where id = t.id and status in ('waiting', 'admitted');
  perform public.rush_room_sweep(t.property_id, t.day);
  return public.rush_ticket_json(t.id);
end $$;

-- ---------------------------------------------------------------------------
-- Live slot states for the timeline: one entry per 30-minute slot of the IST
-- day. "free" while any space is free, "held" when every space is taken and
-- at least one by an unpaid hold, "booked" when every space is booked.
-- Closed hours come from the normal availability endpoint. `mine` lists the
-- slots of the caller's own live hold. No ids or personal data.
-- ---------------------------------------------------------------------------
create or replace function public.rush_slot_states(p_property uuid, p_day date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  day_start timestamptz := (p_day::timestamp) at time zone 'Asia/Kolkata';
  states jsonb;
  mine jsonb;
  ver bigint;
begin
  if not exists (select 1 from public.properties where id = p_property and status = 'published') then
    raise exception 'parking not found' using errcode = 'P0002';
  end if;
  with slots as (
    select i, tstzrange(day_start + make_interval(mins => 30 * i), day_start + make_interval(mins => 30 * (i + 1)), '[)') as r
      from generate_series(0, 47) as i
  ), spaces as (
    select id from public.parking_spaces where property_id = p_property and is_active
  ), per_space as (
    select s.i, sp.id,
           bool_or(b.status <> 'payment_pending') as booked,
           bool_or(b.status = 'payment_pending') as held
      from slots s cross join spaces sp
      left join public.bookings b
        on b.space_id = sp.id and public.booking_is_blocking(b.status)
       and (b.status <> 'payment_pending' or b.hold_expires_at > now())
       and tstzrange(b.starts_at, b.blocked_until, '[)') && s.r
     group by s.i, sp.id
  )
  select coalesce(jsonb_agg(st order by i), '[]'::jsonb) into states from (
    select i, case when count(*) = 0 then 'free'
                   when bool_or(not coalesce(booked, false) and not coalesce(held, false)) then 'free'
                   when bool_or(coalesce(held, false) and not coalesce(booked, false)) then 'held'
                   else 'booked' end as st
      from per_space group by i
  ) x;
  if jsonb_array_length(states) = 0 then
    select jsonb_agg('free') into states from generate_series(0, 47);
  end if;
  select coalesce(jsonb_agg(distinct s.i), '[]'::jsonb) into mine
    from generate_series(0, 47) as s(i)
    join public.bookings b on b.property_id = p_property and b.driver_id = auth.uid()
     and b.status = 'payment_pending' and b.hold_expires_at > now()
     and tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(day_start + make_interval(mins => 30 * s.i), day_start + make_interval(mins => 30 * (s.i + 1)), '[)');
  select coalesce(floor(extract(epoch from max(updated_at)) * 1000), 0)::bigint into ver
    from public.bookings where property_id = p_property and starts_at < day_start + interval '1 day' and blocked_until > day_start;
  return jsonb_build_object('slots', states, 'mine', mine, 'version', ver);
end $$;

-- ---------------------------------------------------------------------------
-- Hold a time for a driver while they pay (server only, after it has
-- authenticated the driver and priced the window with src/lib/pricing.ts).
-- Needs a turn from the line when the space has one. Returns jsonb:
--   { booking_id, space_id, hold_expires_at, ticket }  or  { error, ticket? }
-- error: invalid | not_found | vehicle | closed | queue | already_holding | taken
-- ---------------------------------------------------------------------------
create or replace function public.booking_hold_create(
  p_driver uuid, p_property uuid, p_vehicle uuid, p_starts timestamptz, p_ends timestamptz,
  p_ticket uuid, p_price jsonb
) returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  prop public.properties;
  v public.vehicles;
  d date := (p_starts at time zone 'Asia/Kolkata')::date;
  t public.booking_queue_tickets;
  cap int := public.config_int('rush_capacity', 10);
  admit_s int := public.config_int('rush_admit_seconds', 180);
  sp record;
  bid uuid;
  sid uuid;
begin
  if p_ends <= p_starts or extract(epoch from p_starts)::bigint % 1800 <> 0 or extract(epoch from p_ends)::bigint % 1800 <> 0
     or p_ends - p_starts > interval '24 hours' or p_ends <= now() then
    return jsonb_build_object('error', 'invalid');
  end if;
  select * into prop from public.properties where id = p_property and status = 'published';
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  select * into v from public.vehicles where id = p_vehicle and owner_id = p_driver;
  if not found then return jsonb_build_object('error', 'vehicle'); end if;
  if not (public.property_open_ranges(p_property, p_starts, p_ends) @> tstzrange(p_starts, p_ends, '[)')) then
    return jsonb_build_object('error', 'closed');
  end if;

  perform public.rush_lock(p_property, d);
  perform public.rush_room_sweep(p_property, d);
  if p_ticket is not null then
    select * into t from public.booking_queue_tickets
     where id = p_ticket and user_id = p_driver and property_id = p_property and day = d and status in ('waiting', 'admitted', 'holding');
  end if;
  if t.id is null then
    select * into t from public.booking_queue_tickets
     where user_id = p_driver and property_id = p_property and day = d and status in ('waiting', 'admitted', 'holding');
  end if;
  if t.id is null then
    -- No ticket yet: walk straight in only when nobody is waiting and there's room inside.
    if exists (select 1 from public.booking_queue_tickets where property_id = p_property and day = d and status = 'waiting')
       or (select count(*) from public.booking_queue_tickets where property_id = p_property and day = d and status in ('admitted', 'holding')) >= cap then
      insert into public.booking_queue_tickets (property_id, day, user_id) values (p_property, d, p_driver) returning * into t;
      return jsonb_build_object('error', 'queue', 'ticket', public.rush_ticket_json(t.id));
    end if;
    insert into public.booking_queue_tickets (property_id, day, user_id, status, admitted_at, admit_expires_at)
    values (p_property, d, p_driver, 'admitted', now(), now() + make_interval(secs => admit_s)) returning * into t;
  end if;
  if t.status = 'waiting' then return jsonb_build_object('error', 'queue', 'ticket', public.rush_ticket_json(t.id)); end if;
  if t.status = 'holding' then return jsonb_build_object('error', 'already_holding', 'booking_id', t.booking_id); end if;

  -- First space that fits and is free. The exclusion constraint decides any race.
  for sp in
    select s.id from public.parking_spaces s
     where s.property_id = p_property and s.is_active and v.vehicle_class = any (s.supported_classes)
       and (v.length_cm is null or v.length_cm <= s.length_cm) and (v.width_cm is null or v.width_cm <= s.width_cm)
       and (v.height_cm is null or s.max_height_cm is null or v.height_cm <= s.max_height_cm)
     order by s.label
  loop
    begin
      insert into public.bookings (property_id, space_id, host_id, driver_id, vehicle_id, vehicle_snapshot, starts_at, ends_at,
        buffer_minutes, status, hold_expires_at, parking_fee_paise, service_fee_paise, tax_paise, total_paise,
        commission_paise, host_payout_paise, price_breakdown, cancellation_policy, is_demo)
      values (p_property, sp.id, prop.host_id, p_driver, v.id,
        jsonb_build_object('vehicle_class', v.vehicle_class, 'registration_number', v.registration_number, 'make_model', v.make_model),
        p_starts, p_ends, prop.buffer_minutes, 'payment_pending', now() + make_interval(mins => public.config_int('hold_minutes', 10)),
        (p_price ->> 'parking_fee_paise')::int, coalesce((p_price ->> 'service_fee_paise')::int, 0), coalesce((p_price ->> 'tax_paise')::int, 0),
        (p_price ->> 'total_paise')::int, (p_price ->> 'commission_paise')::int, (p_price ->> 'host_payout_paise')::int,
        coalesce(p_price -> 'breakdown', '{}'::jsonb), prop.cancellation_policy, prop.is_demo)
      returning id, space_id into bid, sid;
      exit;
    exception when exclusion_violation then
      continue; -- someone holds or booked this space for part of the time: try the next one
    end;
  end loop;
  if bid is null then return jsonb_build_object('error', 'taken', 'ticket', public.rush_ticket_json(t.id)); end if;

  update public.booking_queue_tickets set status = 'holding', booking_id = bid, admit_expires_at = null, updated_at = now() where id = t.id;
  return jsonb_build_object('booking_id', bid, 'space_id', sid,
    'hold_expires_at', (select hold_expires_at from public.bookings where id = bid), 'ticket', public.rush_ticket_json(t.id));
end $$;

-- Give a held time back (the driver changed their mind before paying). Their
-- turn continues with a fresh admission window so they can pick again.
create or replace function public.booking_hold_release(p_booking uuid, p_driver uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  b public.bookings;
  d date;
begin
  select * into b from public.bookings where id = p_booking and driver_id = p_driver;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  d := (b.starts_at at time zone 'Asia/Kolkata')::date;
  perform public.rush_lock(b.property_id, d);
  update public.bookings set status = 'cancelled', cancelled_by = 'driver', cancel_reason = 'Released before paying', hold_expires_at = null
   where id = b.id and status = 'payment_pending';
  if not found then return jsonb_build_object('error', 'not_held'); end if;
  update public.booking_queue_tickets
     set status = 'admitted', booking_id = null, admitted_at = now(),
         admit_expires_at = now() + make_interval(secs => public.config_int('rush_admit_seconds', 180)), updated_at = now()
   where booking_id = b.id and status = 'holding';
  perform public.rush_room_sweep(b.property_id, d);
  return jsonb_build_object('released', true);
end $$;

-- Cron: expire every lapsed hold and turn, and move every line along.
create or replace function public.rush_sweep_all()
returns int language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
  n int := 0;
begin
  update public.bookings set status = 'expired' where status = 'payment_pending' and hold_expires_at <= now();
  for r in select distinct property_id, day from public.booking_queue_tickets where status in ('waiting', 'admitted', 'holding') loop
    perform public.rush_lock(r.property_id, r.day);
    perform public.rush_room_sweep(r.property_id, r.day);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Who may call what.
do $$
declare f text;
begin
  foreach f in array array[
    'public.rush_lock(uuid, date)', 'public.rush_room_sweep(uuid, date)', 'public.rush_ticket_json(uuid)',
    'public.booking_hold_create(uuid, uuid, uuid, timestamptz, timestamptz, uuid, jsonb)',
    'public.booking_hold_release(uuid, uuid)', 'public.rush_sweep_all()'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['public.booking_hold_create(uuid, uuid, uuid, timestamptz, timestamptz, uuid, jsonb)', 'public.booking_hold_release(uuid, uuid)', 'public.rush_sweep_all()'] loop
    execute format('grant execute on function %s to service_role', f);
  end loop;
  foreach f in array array['public.rush_enter(uuid, date)', 'public.rush_ticket(uuid)', 'public.rush_leave(uuid)', 'public.rush_slot_states(uuid, date)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
