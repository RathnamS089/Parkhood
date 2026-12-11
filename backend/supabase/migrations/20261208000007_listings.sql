-- Phase 2: listing lifecycle, availability maths and admin verification.
--
-- * property_open_ranges(): the bookable time of a property as a multirange,
--   built from the weekly schedule (Asia/Kolkata wall clock) plus 'open'
--   exceptions minus 'blocked' exceptions.
-- * Deferred constraint triggers stop a host from removing time that a
--   live booking already holds ("cannot silently invalidate bookings").
-- * listing_missing_items() / submit_listing() / review_listing() drive the
--   draft -> pending_verification -> published|rejected flow, with audit logs
--   and a notification to the host.

-- Plain lat/lng columns so the app can read points without parsing EWKB.
alter table public.property_private
  add column lat double precision generated always as (extensions.st_y(location::extensions.geometry)) stored,
  add column lng double precision generated always as (extensions.st_x(location::extensions.geometry)) stored,
  add column entrance_lat double precision generated always as (extensions.st_y(entrance_location::extensions.geometry)) stored,
  add column entrance_lng double precision generated always as (extensions.st_x(entrance_location::extensions.geometry)) stored;
alter table public.properties
  add column approx_lat double precision generated always as (extensions.st_y(approx_location::extensions.geometry)) stored,
  add column approx_lng double precision generated always as (extensions.st_x(approx_location::extensions.geometry)) stored;

-- ---------------------------------------------------------------------------
-- Availability
-- ---------------------------------------------------------------------------
create or replace function public.property_open_ranges(p_property_id uuid, p_from timestamptz, p_to timestamptz)
returns tstzmultirange
language plpgsql stable security definer set search_path = public as $$
declare
  tz constant text := 'Asia/Kolkata';
  weekly tstzmultirange;
  opened tstzmultirange;
  blocked tstzmultirange;
begin
  if p_to <= p_from then
    return '{}'::tstzmultirange;
  end if;
  -- Expand weekly windows over every local date the range touches (starting a
  -- day early so overnight windows that began the day before are included).
  select coalesce(range_agg(tstzrange(
           (d + s.start_time) at time zone tz,
           (d + s.end_time + case when s.end_time <= s.start_time then interval '1 day' else interval '0' end) at time zone tz,
           '[)')), '{}')
    into weekly
    from generate_series(((p_from at time zone tz)::date - 1)::timestamp,
                         (p_to at time zone tz)::date::timestamp, interval '1 day') as g(d)
    join public.availability_schedules s
      on s.property_id = p_property_id and s.weekday = extract(dow from g.d);

  select coalesce(range_agg(during), '{}') into opened
    from public.availability_exceptions
   where property_id = p_property_id and kind = 'open' and during && tstzrange(p_from, p_to);
  select coalesce(range_agg(during), '{}') into blocked
    from public.availability_exceptions
   where property_id = p_property_id and kind = 'blocked' and during && tstzrange(p_from, p_to);

  return ((weekly + opened) - blocked) * tstzmultirange(tstzrange(p_from, p_to, '[)'));
end $$;

/** Raises if any live booking at the property is no longer inside open time. */
create or replace function public.assert_bookings_still_open(p_property_id uuid)
returns void language plpgsql stable security definer set search_path = public as $$
declare
  b record;
  r tstzrange;
begin
  for b in
    select id, code, starts_at, ends_at from public.bookings
     where property_id = p_property_id and ends_at > now()
       and status in ('pending_approval', 'payment_pending', 'confirmed', 'checked_in',
                      'active', 'extension_requested')
  loop
    r := tstzrange(greatest(b.starts_at, now()), b.ends_at, '[)');
    if isempty(r) then continue; end if;
    if not (public.property_open_ranges(p_property_id, lower(r), upper(r)) @> r) then
      raise exception 'This change removes time already booked (booking % on %). Cancel or move that booking first.',
        b.code, to_char(b.starts_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI')
        using errcode = '23514';
    end if;
  end loop;
end $$;

create or replace function public.availability_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.properties where id = coalesce(new.property_id, old.property_id)) then
    perform public.assert_bookings_still_open(coalesce(new.property_id, old.property_id));
  end if;
  return null;
end $$;

-- Deferred, so a schedule can be replaced (delete + insert) in one transaction
-- and is checked once, at commit.
create constraint trigger availability_schedules_guard
  after insert or update or delete on public.availability_schedules
  deferrable initially deferred for each row execute function public.availability_guard();
create constraint trigger availability_exceptions_guard
  after insert or update or delete on public.availability_exceptions
  deferrable initially deferred for each row execute function public.availability_guard();

/** Replace a property's weekly windows. p_windows: [{weekday, start_time, end_time}]. */
create or replace function public.set_weekly_schedule(p_property_id uuid, p_windows jsonb)
returns void language plpgsql security invoker set search_path = public as $$
begin
  if not public.is_property_host(p_property_id) then
    raise exception 'not your listing' using errcode = '42501';
  end if;
  delete from public.availability_schedules where property_id = p_property_id;
  insert into public.availability_schedules (property_id, weekday, start_time, end_time)
  select p_property_id, (w ->> 'weekday')::smallint, (w ->> 'start_time')::time, (w ->> 'end_time')::time
    from jsonb_array_elements(coalesce(p_windows, '[]')) w;
end $$;

-- A listing with live bookings cannot be archived, and a space with live
-- bookings cannot be deactivated or removed.
create or replace function public.listing_booking_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'properties' then
    if new.status = 'archived' and old.status <> 'archived' and exists (
      select 1 from public.bookings where property_id = new.id and ends_at > now()
         and status in ('pending_approval', 'payment_pending', 'confirmed', 'checked_in', 'active', 'extension_requested')) then
      raise exception 'This listing has upcoming bookings. Pause it instead, or cancel those bookings first.' using errcode = '23514';
    end if;
    return new;
  end if;
  -- parking_spaces
  if (tg_op = 'DELETE' or (old.is_active and not new.is_active)) and exists (
    select 1 from public.bookings where space_id = old.id and ends_at > now()
       and status in ('pending_approval', 'payment_pending', 'confirmed', 'checked_in', 'active', 'extension_requested')) then
    raise exception 'Space % has upcoming bookings.', old.label using errcode = '23514';
  end if;
  return coalesce(new, old);
end $$;
create trigger properties_booking_guard before update of status on public.properties
  for each row execute function public.listing_booking_guard();
create trigger spaces_booking_guard before update or delete on public.parking_spaces
  for each row execute function public.listing_booking_guard();

-- ---------------------------------------------------------------------------
-- Listing readiness, submission and review
-- ---------------------------------------------------------------------------
/** Codes for whatever still blocks submission. Empty array = ready. */
create or replace function public.listing_missing_items(p_property_id uuid)
returns text[] language sql stable security definer set search_path = public as $$
  select array_remove(array[
    case when p.title = 'Untitled parking' or char_length(p.title) < 8 then 'title' end,
    case when char_length(coalesce(p.description, '')) < 40 then 'description' end,
    case when pp.property_id is null or p.locality is null then 'location' end,
    case when not exists (select 1 from public.parking_spaces s where s.property_id = p.id and s.is_active) then 'spaces' end,
    case when not exists (select 1 from public.parking_images i where i.property_id = p.id and i.kind = 'space') then 'photo_space' end,
    case when not exists (select 1 from public.parking_images i where i.property_id = p.id and i.kind = 'entrance') then 'photo_entrance' end,
    case when not exists (select 1 from public.availability_schedules a where a.property_id = p.id)
          and not exists (select 1 from public.availability_exceptions e where e.property_id = p.id and e.kind = 'open' and upper(e.during) > now())
         then 'availability' end,
    case when not exists (select 1 from public.property_pricing r where r.property_id = p.id) then 'pricing' end,
    case when char_length(coalesce(pp.entry_instructions, '')) < 10 then 'access' end,
    case when not (p.declared_owner_or_permitted and p.declared_accurate and p.declared_not_public_land) then 'declarations' end
  ], null)
  from public.properties p
  left join public.property_private pp on pp.property_id = p.id
  where p.id = p_property_id;
$$;

create or replace function public.submit_listing(p_property_id uuid, p_document_paths text[] default '{}', p_notes text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  missing text[];
  req_id uuid;
  p record;
begin
  select * into p from public.properties where id = p_property_id;
  if p is null or p.host_id <> auth.uid() then
    raise exception 'not your listing' using errcode = '42501';
  end if;
  if p.status not in ('draft', 'rejected') then
    raise exception 'This listing is already %', replace(p.status::text, '_', ' ') using errcode = '23514';
  end if;
  if exists (select 1 from unnest(coalesce(p_document_paths, '{}')) d where d not like auth.uid()::text || '/%') then
    raise exception 'documents must be in your own folder' using errcode = '42501';
  end if;
  missing := public.listing_missing_items(p_property_id);
  if cardinality(missing) > 0 then
    raise exception 'Listing is incomplete: %', array_to_string(missing, ', ') using errcode = '23514';
  end if;
  update public.properties set status = 'pending_verification', rejection_reason = null where id = p_property_id;
  insert into public.verification_requests (property_id, host_id, kind, document_paths, notes)
  values (p_property_id, p.host_id, 'listing', coalesce(p_document_paths, '{}'), p_notes)
  returning id into req_id;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'listing.submitted', 'property', p_property_id::text, jsonb_build_object('verification_request_id', req_id));
  return req_id;
end $$;

create or replace function public.review_listing(p_property_id uuid, p_approve boolean, p_notes text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  p record;
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  select * into p from public.properties where id = p_property_id for update;
  if p is null then
    raise exception 'listing not found' using errcode = 'P0002';
  end if;
  if p.status <> 'pending_verification' then
    raise exception 'This listing is not awaiting verification' using errcode = '23514';
  end if;
  if not p_approve and char_length(coalesce(trim(p_notes), '')) < 5 then
    raise exception 'Give the host a reason so they can fix it' using errcode = '23514';
  end if;

  if p_approve then
    update public.properties
       set status = 'published', verified_at = now(), verified_by = auth.uid(),
           published_at = coalesce(published_at, now()), rejection_reason = null
     where id = p_property_id;
  else
    update public.properties set status = 'rejected', rejection_reason = trim(p_notes) where id = p_property_id;
  end if;

  update public.verification_requests
     set status = case when p_approve then 'approved'::public.verification_status else 'rejected'::public.verification_status end,
         reviewer_id = auth.uid(), reviewer_notes = p_notes, reviewed_at = now()
   where property_id = p_property_id and status = 'pending';

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), case when p_approve then 'listing.approved' else 'listing.rejected' end,
          'property', p_property_id::text, jsonb_build_object('notes', p_notes));

  insert into public.notifications (user_id, kind, title, body, link)
  values (p.host_id, 'listing_review',
          case when p_approve then 'Your listing is live' else 'Your listing needs changes' end,
          case when p_approve then format('"%s" passed verification and drivers can now book it.', p.title)
               else format('"%s" was not approved: %s', p.title, trim(p_notes)) end,
          '/host/listings/' || p_property_id);
end $$;

revoke execute on function public.review_listing(uuid, boolean, text) from public, anon;
revoke execute on function public.submit_listing(uuid, text[], text) from public, anon;
revoke execute on function public.set_weekly_schedule(uuid, jsonb) from public, anon;
grant execute on function public.review_listing(uuid, boolean, text) to authenticated;
grant execute on function public.submit_listing(uuid, text[], text) to authenticated;
grant execute on function public.set_weekly_schedule(uuid, jsonb) to authenticated;
revoke execute on function public.assert_bookings_still_open(uuid) from public, anon, authenticated;
