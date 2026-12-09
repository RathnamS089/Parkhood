-- Phase 3: driver search. Safe to re-run.
--
-- search_parking() returns published listings near a destination that have at
-- least one active space the driver's vehicle fits and, when a time window is
-- given, a space that is open and free for the whole window (including the
-- host's buffer). Distances use the public approximate location, so results
-- never reveal the exact address. Each call logs an anonymous search event
-- (destination rounded to ~1 km, no user id) for the demand heatmap.

create or replace function public.search_parking(
  p_lat double precision,
  p_lng double precision,
  p_radius_m int default 1500,
  p_starts timestamptz default null,
  p_ends timestamptz default null,
  p_vehicle_class public.vehicle_class default null,
  p_vehicle_length_cm int default null,
  p_vehicle_width_cm int default null,
  p_vehicle_height_cm int default null,
  p_max_hourly_paise int default null,
  p_covered boolean default false,
  p_ev boolean default false,
  p_cctv boolean default false,
  p_security boolean default false,
  p_instant boolean default false,
  p_query text default null,
  p_limit int default 50
)
returns table (
  property_id uuid,
  title text,
  locality text,
  property_type public.property_type,
  approx_lat double precision,
  approx_lng double precision,
  distance_m int,
  hourly_paise int,
  daily_paise int,
  weekly_paise int,
  monthly_paise int,
  weekend_hourly_paise int,
  long_stay_discount_bps int,
  min_duration_minutes int,
  max_duration_minutes int,
  covered boolean,
  ev_charging boolean,
  cctv boolean,
  security_guard boolean,
  lighting boolean,
  gated boolean,
  instant_book boolean,
  is_demo boolean,
  cover_path text,
  fitting_spaces int,
  free_spaces int
)
language plpgsql volatile security definer set search_path = public, extensions as $$
#variable_conflict use_column
declare
  dest extensions.geography;
  radius int := least(greatest(coalesce(p_radius_m, 1500), 100), 5000);
  lim int := least(greatest(coalesce(p_limit, 50), 1), 100);
  n int;
begin
  if p_lat is null or p_lng is null or p_lat not between 12.6 and 13.4 or p_lng not between 77.2 and 78.0 then
    raise exception 'Search within Bengaluru' using errcode = '22023';
  end if;
  if (p_starts is null) <> (p_ends is null) or (p_starts is not null and p_ends <= p_starts) then
    raise exception 'Give both a start and an end time, end after start' using errcode = '22023';
  end if;
  dest := extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography;

  return query
  with cand as (
    select p.*, extensions.st_distance(p.approx_location, dest) as dist
      from public.properties p
      join public.hosts h on h.user_id = p.host_id
     where p.status = 'published' and not h.vacation_mode
       and p.approx_location is not null
       and extensions.st_dwithin(p.approx_location, dest, radius)
  ),
  fit as (
    select s.id, s.property_id, s.covered
      from public.parking_spaces s
      join cand c on c.id = s.property_id
     where s.is_active
       and (p_vehicle_class is null or p_vehicle_class = any (s.supported_classes))
       and (p_vehicle_length_cm is null or s.length_cm >= p_vehicle_length_cm)
       and (p_vehicle_width_cm is null or s.width_cm >= p_vehicle_width_cm)
       and (p_vehicle_height_cm is null or s.max_height_cm is null or s.max_height_cm >= p_vehicle_height_cm)
       and (p_vehicle_width_cm is null or s.entrance_width_cm is null or s.entrance_width_cm >= p_vehicle_width_cm + 20)
  ),
  free as (
    select f.* from fit f join cand c on c.id = f.property_id
     where p_starts is null or not exists (
       select 1 from public.bookings b
        where b.space_id = f.id
          and b.status in ('pending_approval', 'payment_pending', 'confirmed', 'checked_in',
                           'active', 'extension_requested', 'overstayed')
          and (b.status <> 'payment_pending' or b.hold_expires_at is null or b.hold_expires_at > now())
          and tstzrange(b.starts_at, b.blocked_until, '[)')
              && tstzrange(p_starts, p_ends + make_interval(mins => c.buffer_minutes), '[)'))
  ),
  agg as (
    select c.id,
           (select count(*) from fit f where f.property_id = c.id)::int as n_fit,
           (select count(*) from free f where f.property_id = c.id)::int as n_free,
           exists (select 1 from fit f where f.property_id = c.id and f.covered) as any_covered
      from cand c
  )
  select c.id, c.title, c.locality, c.property_type, c.approx_lat, c.approx_lng,
         round(c.dist)::int,
         pr.hourly_paise, pr.daily_paise, pr.weekly_paise, pr.monthly_paise, pr.weekend_hourly_paise,
         pr.long_stay_discount_bps, pr.min_duration_minutes, pr.max_duration_minutes,
         (a.any_covered or coalesce(fa.weather_protection, false)),
         coalesce(fa.ev_charging, false), coalesce(fa.cctv, false), coalesce(fa.security_guard, false),
         coalesce(fa.lighting, false), coalesce(fa.gated, false),
         c.instant_book, c.is_demo,
         (select i.storage_path from public.parking_images i where i.property_id = c.id
           order by (i.kind = 'space') desc, i.sort_order, i.created_at limit 1),
         a.n_fit, a.n_free
    from cand c
    join agg a on a.id = c.id
    join public.property_pricing pr on pr.property_id = c.id
    left join public.property_facilities fa on fa.property_id = c.id
   where a.n_fit > 0
     and (p_max_hourly_paise is null or pr.hourly_paise <= p_max_hourly_paise)
     and (not p_covered or a.any_covered or coalesce(fa.weather_protection, false))
     and (not p_ev or coalesce(fa.ev_charging, false))
     and (not p_cctv or coalesce(fa.cctv, false))
     and (not p_security or coalesce(fa.security_guard, false))
     and (not p_instant or c.instant_book)
     and (p_starts is null or (
           a.n_free > 0
       and p_starts >= now() + make_interval(mins => c.min_notice_minutes) - interval '1 minute'
       and p_starts <= now() + make_interval(days => c.advance_booking_days)
       and extract(epoch from (p_ends - p_starts)) / 60 between pr.min_duration_minutes and pr.max_duration_minutes
       and public.property_open_ranges(c.id, p_starts, p_ends) @> tstzrange(p_starts, p_ends, '[)')))
   order by c.dist, pr.hourly_paise, c.id
   limit lim;

  get diagnostics n = row_count;
  insert into public.search_events (query_text, destination, starts_at, ends_at, vehicle_class, result_count)
  values (left(nullif(trim(p_query), ''), 100),
          extensions.st_setsrid(extensions.st_makepoint(round(p_lng::numeric, 2), round(p_lat::numeric, 2)), 4326)::extensions.geography,
          p_starts, p_ends, p_vehicle_class, n);
end $$;

revoke execute on function public.search_parking(double precision, double precision, int, timestamptz, timestamptz,
  public.vehicle_class, int, int, int, int, boolean, boolean, boolean, boolean, boolean, text, int) from public, anon;
grant execute on function public.search_parking(double precision, double precision, int, timestamptz, timestamptz,
  public.vehicle_class, int, int, int, int, boolean, boolean, boolean, boolean, boolean, text, int) to authenticated;

/** Is one space-fit listing free for a window? Used by the details page. */
create or replace function public.listing_availability(p_property_id uuid, p_starts timestamptz, p_ends timestamptz)
returns table (space_id uuid, label text, free boolean)
language sql stable security definer set search_path = public as $$
  select s.id, s.label,
         public.property_open_ranges(p.id, p_starts, p_ends) @> tstzrange(p_starts, p_ends, '[)')
         and not exists (
           select 1 from public.bookings b
            where b.space_id = s.id
              and b.status in ('pending_approval', 'payment_pending', 'confirmed', 'checked_in',
                               'active', 'extension_requested', 'overstayed')
              and (b.status <> 'payment_pending' or b.hold_expires_at is null or b.hold_expires_at > now())
              and tstzrange(b.starts_at, b.blocked_until, '[)')
                  && tstzrange(p_starts, p_ends + make_interval(mins => p.buffer_minutes), '[)'))
    from public.properties p
    join public.parking_spaces s on s.property_id = p.id and s.is_active
   where p.id = p_property_id and p.status = 'published' and p_ends > p_starts
   order by s.label;
$$;
revoke execute on function public.listing_availability(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.listing_availability(uuid, timestamptz, timestamptz) to authenticated;

notify pgrst, 'reload schema';
