-- ---------------------------------------------------------------------------
-- Admin space (shared mode): suspensions, dispute decisions and manual
-- refunds, plus read models for the admin pages.
--
-- Every function checks public.is_admin() itself and writes audit_logs, so
-- the /api/admin routes call them with the admin's own session (RLS on) and
-- the database re-checks the role. Money moves through refund_open (the same
-- refund rows as driver cancellations); the server then sends each refund to
-- Razorpay and refund_mark records the outcome.
--
-- Re-runnable: columns and tables use IF NOT EXISTS, functions are replaced.
-- ---------------------------------------------------------------------------

-- 1. Suspension state on the profile -----------------------------------------
alter table public.profiles add column if not exists suspended_at timestamptz;
alter table public.profiles add column if not exists suspended_reason text check (char_length(suspended_reason) <= 500);
alter table public.profiles add column if not exists suspended_by uuid references auth.users (id) on delete set null;

-- Only an admin (or the server) changes suspension fields; a suspended user
-- can't clear their own.
create or replace function public.profiles_suspension_guard()
returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and not public.is_admin()
     and (new.suspended_at is distinct from old.suspended_at
          or new.suspended_reason is distinct from old.suspended_reason
          or new.suspended_by is distinct from old.suspended_by) then
    raise exception 'only admins change suspensions' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists profiles_suspension_guard on public.profiles;
create trigger profiles_suspension_guard before update on public.profiles
  for each row execute function public.profiles_suspension_guard();

create or replace function public.is_suspended(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = p_user and suspended_at is not null);
$$;
revoke execute on function public.is_suspended(uuid) from public, anon;
grant execute on function public.is_suspended(uuid) to authenticated, service_role;

-- Listings a suspension paused, so lifting it puts back exactly those.
create table if not exists public.suspension_paused_properties (
  user_id uuid not null references auth.users (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  paused_at timestamptz not null default now(),
  primary key (user_id, property_id)
);
alter table public.suspension_paused_properties enable row level security;
drop policy if exists suspension_paused_admin on public.suspension_paused_properties;
create policy suspension_paused_admin on public.suspension_paused_properties for select using (public.is_admin());
revoke insert, update, delete on public.suspension_paused_properties from anon, authenticated;

-- A suspended host can't put a paused listing back in search.
create or replace function public.properties_suspension_guard()
returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and not public.is_admin()
     and new.status = 'published' and old.status <> 'published'
     and public.is_suspended(new.host_id) then
    raise exception 'this account is suspended' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists properties_suspension_guard on public.properties;
create trigger properties_suspension_guard before update on public.properties
  for each row execute function public.properties_suspension_guard();

-- A suspended driver can't start a booking (their sign-in is also banned by
-- the server; this covers a session that was already open).
create or replace function public.bookings_suspension_guard()
returns trigger language plpgsql as $$
begin
  if public.is_suspended(new.driver_id) then
    raise exception 'this account is suspended' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists bookings_suspension_guard on public.bookings;
create trigger bookings_suspension_guard before insert on public.bookings
  for each row execute function public.bookings_suspension_guard();

-- 2. Shared helpers -------------------------------------------------------------
create or replace function public.admin_require()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Only ParkFee admins can do this' using errcode = '42501';
  end if;
end $$;

create or replace function public.admin_display_name(p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(nullif(trim(full_name), ''), split_part(email::text, '@', 1), 'Unknown')
    from public.profiles where id = p_user;
$$;

-- One booking as the admin pages show it (AdminBooking in src/admin/types.ts).
create or replace function public.admin_booking_json(p_booking uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  with b as (select * from public.bookings where id = p_booking),
  pay as (
    select * from public.payments
     where booking_id = p_booking and purpose = 'booking' and status in ('captured', 'partially_refunded', 'refunded')
     order by created_at desc limit 1
  ),
  paid as (
    select coalesce(sum(amount_paise), 0)::int as paise from public.payments
     where booking_id = p_booking and status in ('captured', 'partially_refunded', 'refunded')
  ),
  ref as (
    select coalesce(sum(amount_paise) filter (where status <> 'failed'), 0)::int as paise,
           coalesce(bool_or(status = 'pending'), false) as pending
      from public.refunds where booking_id = p_booking
  )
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
    'platform_fee_paise', b.service_fee_paise,
    'tax_paise', b.tax_paise,
    'total_paise', greatest(b.total_paise, (select paise from paid)),
    'refunded_paise', (select paise from ref),
    'refundable_paise', greatest(0, (select paise from paid) - (select paise from ref)),
    'payment', (select case when pay.id is null then null else jsonb_build_object(
        'provider', 'razorpay',
        'payment_id', pay.provider_payment_id,
        'test_mode', null,
        'status', case when (select pending from ref) then 'refund_pending' else pay.status end) end
      from (select 1) one left join pay on true),
    'hold_expires_at', b.hold_expires_at,
    'created_at', b.created_at
  )
  from b join public.properties p on p.id = b.property_id;
$$;

-- 3. Read models ----------------------------------------------------------------
create or replace function public.admin_bookings(p_since timestamptz default null, p_reference text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_require();
  return coalesce((
    select jsonb_agg(public.admin_booking_json(b.id) order by b.created_at desc)
      from public.bookings b
     where (p_reference is null or b.code = upper(regexp_replace(trim(p_reference), '^PF-', '', 'i')))
       and (p_since is null or b.created_at >= p_since)
       and (p_reference is not null or p_since is not null)
  ), '[]'::jsonb);
end $$;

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
        'refund_paise', d.refund_paise,
        'resolved_at', d.resolved_at
      ) order by d.created_at)
      from public.disputes d
     where (d.status in ('resolved', 'rejected')) = p_closed
  ), '[]'::jsonb);
end $$;

create or replace function public.admin_users()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_require();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', pr.id,
        'name', coalesce(nullif(trim(pr.full_name), ''), split_part(pr.email::text, '@', 1)),
        'email', pr.email,
        'phone', pr.phone,
        'roles', coalesce((select jsonb_agg(r.role order by r.role) from public.user_roles r where r.user_id = pr.id), '[]'::jsonb),
        'joined_at', pr.created_at,
        'bookings', (select count(*) from public.bookings b where b.driver_id = pr.id or b.host_id = pr.id),
        'listings', (select count(*) from public.properties p where p.host_id = pr.id and p.status <> 'archived'),
        'status', case when pr.suspended_at is null then 'active' else 'suspended' end,
        'suspended_reason', pr.suspended_reason,
        'suspended_at', pr.suspended_at,
        'kind', 'account'
      ) order by pr.suspended_at desc nulls last, pr.created_at desc)
      from public.profiles pr
  ), '[]'::jsonb);
end $$;

create or replace function public.admin_listings(p_reviewed boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_require();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'title', p.title,
        'area', coalesce(p.locality, p.city),
        'address', pv.address_line,
        'lat', pv.lat,
        'lng', pv.lng,
        'host', jsonb_build_object(
          'id', p.host_id,
          'name', public.admin_display_name(p.host_id),
          'joined_at', (select created_at from public.profiles where id = p.host_id),
          'live_listings', (select count(*) from public.properties q where q.host_id = p.host_id and q.status = 'published')),
        'submitted_at', coalesce(vr.created_at, p.updated_at),
        'status', case p.status when 'pending_verification' then 'pending' when 'rejected' then 'rejected' else 'approved' end,
        'hourly_paise', pp.hourly_paise,
        'bays', (select count(*) from public.parking_spaces s where s.property_id = p.id and s.is_active),
        'vehicle_types', coalesce((select jsonb_agg(distinct c) from public.parking_spaces s, unnest(s.supported_classes) c where s.property_id = p.id and s.is_active), '[]'::jsonb),
        'photo_paths', coalesce((select jsonb_agg(jsonb_build_object('path', i.storage_path, 'kind', i.kind) order by i.sort_order) from public.parking_images i where i.property_id = p.id), '[]'::jsonb),
        'document_paths', to_jsonb(coalesce(vr.document_paths, '{}')),
        'missing', to_jsonb(public.listing_missing_items(p.id)),
        'notes', coalesce(p.rejection_reason, vr.reviewer_notes),
        'reviewed_at', vr.reviewed_at,
        'reviewed_by', case when vr.reviewer_id is null then null else public.admin_display_name(vr.reviewer_id) end,
        'is_demo', p.is_demo
      ) order by coalesce(vr.created_at, p.updated_at) desc)
      from public.properties p
      left join public.property_private pv on pv.property_id = p.id
      left join public.property_pricing pp on pp.property_id = p.id
      left join lateral (
        select * from public.verification_requests v
         where v.property_id = p.id and v.kind = 'listing'
         order by v.created_at desc limit 1
      ) vr on true
     where case when p_reviewed then vr.reviewed_at is not null and p.status in ('published', 'paused', 'rejected')
                else p.status = 'pending_verification' end
     limit 200
  ), '[]'::jsonb);
end $$;

-- Live: holds, people parked, arrivals in the next day and the booking lines.
create or replace function public.admin_live()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  perform public.admin_require();
  return jsonb_build_object(
    'holds', coalesce((select jsonb_agg(public.admin_booking_json(id) order by hold_expires_at)
        from public.bookings where status = 'payment_pending' and hold_expires_at > now()), '[]'::jsonb),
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
              'hold_seconds', 600,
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

-- Money inputs: paid bookings in the period and payouts made.
create or replace function public.admin_payouts(p_since timestamptz)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_require();
  return coalesce((
    select jsonb_agg(jsonb_build_object('host_id', host_id, 'amount_paise', amount_paise, 'at', created_at))
      from public.payouts where status in ('processing', 'processed') and created_at >= p_since
  ), '[]'::jsonb);
end $$;

create or replace function public.admin_audit(p_limit int default 8)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_require();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', a.id::text, 'at', a.created_at,
        'actor', coalesce(public.admin_display_name(a.actor_id), 'System'),
        'action', a.action, 'entity_type', a.entity_type, 'entity_id', a.entity_id, 'details', a.details,
        'target', case a.entity_type
          when 'property' then (select title from public.properties where id::text = a.entity_id)
          when 'user' then (select public.admin_display_name(id) from public.profiles where id::text = a.entity_id)
          when 'booking' then (select code from public.bookings where id::text = a.entity_id)
          when 'dispute' then (select b.code from public.disputes d join public.bookings b on b.id = d.booking_id where d.id::text = a.entity_id)
        end
      ) order by a.created_at desc)
      from (select * from public.audit_logs where action like 'listing.%' or action like 'admin.%'
             order by created_at desc limit least(greatest(p_limit, 1), 50)) a
  ), '[]'::jsonb);
end $$;

-- 4. Actions ---------------------------------------------------------------------

-- Suspend or lift. Suspending pauses the host's live listings (remembered, so
-- lifting republishes the same ones) and blocks new bookings; the server also
-- bans the sign-in. Existing bookings stay.
create or replace function public.admin_set_suspension(p_user uuid, p_suspend boolean, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  why text := nullif(trim(coalesce(p_reason, '')), '');
  paused int := 0;
  restored int := 0;
begin
  perform public.admin_require();
  if not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'User not found' using errcode = 'P0002';
  end if;
  if p_suspend then
    if p_user = auth.uid() then
      raise exception 'You can''t suspend your own account' using errcode = '23514';
    end if;
    if exists (select 1 from public.user_roles where user_id = p_user and role = 'admin') then
      raise exception 'Admins can''t be suspended from here' using errcode = '42501';
    end if;
    if char_length(coalesce(why, '')) < 5 then
      raise exception 'Add a reason (at least a few words)' using errcode = '23514';
    end if;
    update public.profiles
       set suspended_at = coalesce(suspended_at, now()), suspended_reason = left(why, 500), suspended_by = auth.uid()
     where id = p_user;
    insert into public.suspension_paused_properties (user_id, property_id)
    select p_user, id from public.properties where host_id = p_user and status = 'published'
    on conflict do nothing;
    update public.properties set status = 'paused' where host_id = p_user and status = 'published';
    get diagnostics paused = row_count;
    -- Their places in booking lines go too.
    update public.booking_queue_tickets set status = 'left', updated_at = now()
     where user_id = p_user and status in ('waiting', 'admitted');
  else
    update public.profiles set suspended_at = null, suspended_reason = null, suspended_by = null where id = p_user;
    update public.properties p set status = 'published'
      from public.suspension_paused_properties s
     where s.user_id = p_user and s.property_id = p.id and p.status = 'paused' and p.verified_at is not null;
    get diagnostics restored = row_count;
    delete from public.suspension_paused_properties where user_id = p_user;
  end if;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), case when p_suspend then 'admin.user_suspended' else 'admin.user_reinstated' end, 'user', p_user::text,
          jsonb_build_object('reason', why, 'listings_paused', paused, 'listings_restored', restored));
  return jsonb_build_object('suspended', p_suspend, 'listings_paused', paused, 'listings_restored', restored);
end $$;

-- Refund part or all of a paid booking. Opens a refund row (capped at what's
-- left) and tells the driver; returns what the server needs to send it.
create or replace function public.admin_refund(p_booking uuid, p_amount_paise int, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  why text := nullif(trim(coalesce(p_reason, '')), '');
  b public.bookings;
  pay public.payments;
  left_paise int;
  rid uuid;
  amount int;
begin
  perform public.admin_require();
  if p_amount_paise is null or p_amount_paise < 100 then
    raise exception 'Refund at least ₹1' using errcode = '23514';
  end if;
  if char_length(coalesce(why, '')) < 5 then
    raise exception 'Add a reason (at least a few words). The driver sees it.' using errcode = '23514';
  end if;
  select * into b from public.bookings where id = p_booking;
  if not found then
    raise exception 'Booking not found' using errcode = 'P0002';
  end if;
  -- The newest paid payment on the booking (an extension's payment refunds separately).
  select * into pay from public.payments
   where booking_id = p_booking and status in ('captured', 'partially_refunded')
   order by (purpose = 'booking') desc, created_at desc limit 1
   for update;
  if not found then
    raise exception 'This booking has no payment left to refund' using errcode = '23514';
  end if;
  select pay.amount_paise - coalesce(sum(amount_paise) filter (where status <> 'failed'), 0)
    into left_paise from public.refunds where payment_id = pay.id;
  if p_amount_paise > left_paise then
    raise exception 'At most ₹% can still be refunded on this payment', left_paise / 100 using errcode = '23514';
  end if;
  rid := public.refund_open(pay.id, p_amount_paise, 'admin: ' || left(why, 180), auth.uid());
  select amount_paise into amount from public.refunds where id = rid;

  insert into public.notifications (user_id, kind, title, body, link, booking_id, dedupe_key)
  values (b.driver_id, 'payment', 'Refund from ParkFee support',
          format('₹%s is on its way back for booking %s: %s',
                 case when amount % 100 = 0 then (amount / 100)::text else to_char(amount / 100.0, 'FM999999990.00') end, b.code, left(why, 300)),
          '/bookings/' || b.id, b.id, 'admin_refund:' || rid);
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'admin.refund', 'booking', b.id::text,
          jsonb_build_object('refund_id', rid, 'amount_paise', amount, 'reason', why, 'reference', b.code));
  return jsonb_build_object('refund_id', rid, 'amount_paise', amount, 'provider_payment_id', pay.provider_payment_id);
end $$;

-- Act on a dispute: investigate, refund (and resolve) or close without one.
create or replace function public.admin_dispute_action(p_dispute uuid, p_action text, p_note text default null, p_amount_paise int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  d public.disputes;
  note text := nullif(trim(coalesce(p_note, '')), '');
  r jsonb := null;
begin
  perform public.admin_require();
  select * into d from public.disputes where id = p_dispute for update;
  if not found then
    raise exception 'Dispute not found' using errcode = 'P0002';
  end if;
  if d.status in ('resolved', 'rejected') then
    raise exception 'This dispute is already closed' using errcode = '23514';
  end if;
  if p_action not in ('investigate', 'refund', 'reject') then
    raise exception 'action must be investigate, refund or reject' using errcode = '22023';
  end if;
  if p_action <> 'investigate' and char_length(coalesce(note, '')) < 5 then
    raise exception 'Add a short note for the driver (at least a few words)' using errcode = '23514';
  end if;

  if p_action = 'investigate' then
    update public.disputes set status = 'investigating', resolution = coalesce(note, resolution) where id = d.id;
  elsif p_action = 'refund' then
    r := public.admin_refund(d.booking_id, p_amount_paise, note);
    update public.disputes
       set status = 'resolved', resolution = note, refund_paise = (r->>'amount_paise')::int, resolved_by = auth.uid(), resolved_at = now()
     where id = d.id;
  else
    update public.disputes set status = 'rejected', resolution = note, resolved_by = auth.uid(), resolved_at = now() where id = d.id;
    insert into public.notifications (user_id, kind, title, body, booking_id, dedupe_key)
    values (d.raised_by, 'support', 'Update on your report', left(note, 500), d.booking_id, 'dispute_closed:' || d.id);
  end if;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'admin.dispute_' || p_action, 'dispute', d.id::text, jsonb_build_object('note', note, 'refund', r));
  return jsonb_build_object('dispute_id', d.id, 'refund', r);
end $$;

-- 5. Grants: signed-in users may call these; each one checks the admin role.
do $$
declare f text;
begin
  foreach f in array array[
    'public.admin_bookings(timestamptz, text)',
    'public.admin_disputes(boolean)',
    'public.admin_users()',
    'public.admin_listings(boolean)',
    'public.admin_live()',
    'public.admin_payouts(timestamptz)',
    'public.admin_audit(int)',
    'public.admin_set_suspension(uuid, boolean, text)',
    'public.admin_refund(uuid, int, text)',
    'public.admin_dispute_action(uuid, text, text, int)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
  foreach f in array array['public.admin_booking_json(uuid)', 'public.admin_display_name(uuid)', 'public.admin_require()'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
