-- Street photos of each public lot, taken at the lot's exact location and kept
-- in Supabase Storage, so the driver app can show pictures of a lot instead of
-- a map. scripts/seed-public-lots.mjs picks up to a few Mapillary photos per
-- lot (closest to the lot and facing it), copies them into the
-- public-lot-photos bucket and lists them in public_lots.photos.
-- Photos © Mapillary contributors, CC BY-SA 4.0: the app credits each one.
-- Re-runnable.

alter table public.public_lots
  add column if not exists photos jsonb not null default '[]'::jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'public_lots_photos_shape') then
    alter table public.public_lots add constraint public_lots_photos_shape
      check (jsonb_typeof(photos) = 'array' and jsonb_array_length(photos) <= 6);
  end if;
end $$;

comment on column public.public_lots.photos is
  'Street photos of the lot, best first: [{id (Mapillary image id), path (in the public-lot-photos bucket), creator, captured_at, heading, distance_m}].';

-- Lots that only have a Mapillary id from the first seed get their photos copied on the next run.
update public.public_lots set photo_checked_at = null
where photos = '[]'::jsonb and photo_id is not null;

-- Public bucket: anyone can view the pictures; only the service role (the seed script) writes.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('public-lot-photos', 'public-lot-photos', true, 2097152, array['image/jpeg'])
on conflict (id) do nothing;

drop policy if exists "public lot photos read" on storage.objects;
create policy "public lot photos read" on storage.objects for select
  using (bucket_id = 'public-lot-photos');

-- Same as before, plus the photos. The return type changes, so drop first.
drop function if exists public.public_lots_near(double precision, double precision, integer, integer);
create function public.public_lots_near(p_lat double precision, p_lng double precision, p_radius_m integer default 1500, p_limit integer default 20)
returns table (
  id text, name text, vehicle text, layout text, access text, fee text, capacity integer,
  operator text, opening_hours text, lat double precision, lng double precision,
  photo_id text, photo_creator text, photos jsonb, distance_m integer
)
language sql stable security invoker set search_path = ''
as $$
  with here as (select extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography as g)
  select l.id, l.name, l.vehicle, l.layout, l.access, l.fee, l.capacity, l.operator, l.opening_hours, l.lat, l.lng,
         l.photo_id, l.photo_creator, l.photos, round(extensions.st_distance(l.location, here.g))::integer
  from public.public_lots l, here
  where extensions.st_dwithin(l.location, here.g, least(greatest(p_radius_m, 50), 10000))
  -- Lots with photos first within each 100 m band, so the list leads with pictures.
  order by round(extensions.st_distance(l.location, here.g) / 100), (jsonb_array_length(l.photos) = 0),
           extensions.st_distance(l.location, here.g), (l.name is null)
  limit least(greatest(p_limit, 1), 100);
$$;

revoke all on function public.public_lots_near(double precision, double precision, integer, integer) from public;
grant execute on function public.public_lots_near(double precision, double precision, integer, integer) to anon, authenticated, service_role;
