-- Public parking lots in Bengaluru, from OpenStreetMap (amenity=parking and
-- amenity=motorcycle_parking), with an optional Mapillary street photo.
-- Filled by scripts/seed-public-lots.mjs (run locally or from the
-- "Refresh public parking lots" GitHub workflow) with the service role.
-- Read-only for everyone else. Not bookable: the app shows them with a
-- photo and a directions link, never as free or taken.
-- Data © OpenStreetMap contributors (ODbL); photos © Mapillary contributors (CC BY-SA 4.0).

create table public.public_lots (
  id text primary key check (id ~ '^osm:(node|way|relation)/[0-9]+$'),
  name text check (char_length(name) <= 200),
  vehicle text not null check (vehicle in ('car', 'two_wheeler')),
  layout text check (layout in ('surface', 'multi_storey', 'underground', 'street_side', 'rooftop')),
  access text not null default 'public' check (access in ('public', 'customers')),
  fee text not null default 'unknown' check (fee in ('free', 'paid', 'unknown')),
  capacity integer check (capacity > 0),
  operator text check (char_length(operator) <= 200),
  opening_hours text check (char_length(opening_hours) <= 300),
  lat double precision not null check (lat between 12.6 and 13.4),
  lng double precision not null check (lng between 77.2 and 78.0),
  location extensions.geography(point, 4326)
    generated always as (extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326)::extensions.geography) stored,
  -- Mapillary image id of the closest street photo, if one was found.
  photo_id text check (photo_id ~ '^[0-9]{1,30}$'),
  photo_creator text check (char_length(photo_creator) <= 100),
  photo_checked_at timestamptz,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index public_lots_location_idx on public.public_lots using gist (location);

comment on table public.public_lots is 'Public parking lots from OpenStreetMap, with an optional Mapillary photo. Not bookable.';

alter table public.public_lots enable row level security;
create policy "public lots are readable by everyone" on public.public_lots for select to anon, authenticated using (true);
revoke all on public.public_lots from anon, authenticated;
grant select on public.public_lots to anon, authenticated;

-- Lots within p_radius_m of a point, closest first, named lots first on ties.
create or replace function public.public_lots_near(p_lat double precision, p_lng double precision, p_radius_m integer default 1500, p_limit integer default 20)
returns table (
  id text, name text, vehicle text, layout text, access text, fee text, capacity integer,
  operator text, opening_hours text, lat double precision, lng double precision,
  photo_id text, photo_creator text, distance_m integer
)
language sql stable security invoker set search_path = ''
as $$
  with here as (select extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography as g)
  select l.id, l.name, l.vehicle, l.layout, l.access, l.fee, l.capacity, l.operator, l.opening_hours, l.lat, l.lng,
         l.photo_id, l.photo_creator, round(extensions.st_distance(l.location, here.g))::integer
  from public.public_lots l, here
  where extensions.st_dwithin(l.location, here.g, least(greatest(p_radius_m, 50), 10000))
  order by extensions.st_distance(l.location, here.g), (l.name is null)
  limit least(greatest(p_limit, 1), 100);
$$;

revoke all on function public.public_lots_near(double precision, double precision, integer, integer) from public;
grant execute on function public.public_lots_near(double precision, double precision, integer, integer) to anon, authenticated, service_role;
