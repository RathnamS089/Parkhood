-- ParkFee marketplace: properties, spaces, photos, facilities, pricing, availability.
-- Public data lives in `properties`; the exact address, exact coordinates and
-- entry instructions live in `property_private`, readable only by the host,
-- admins, and drivers holding a confirmed booking.

create type public.listing_status as enum
  ('draft', 'pending_verification', 'published', 'paused', 'rejected', 'archived');
create type public.property_type as enum
  ('independent_house', 'apartment', 'villa', 'commercial', 'other');
create type public.access_method as enum ('open_access', 'host_assisted', 'security_assisted');

create table public.properties (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.hosts (user_id) on delete cascade,
  title text not null default 'Untitled parking' check (char_length(title) between 3 and 100),
  description text check (char_length(description) <= 2000),
  property_type public.property_type not null default 'independent_house',
  -- Public, approximate location: rounded to ~150 m so the home is not pinpointed.
  locality text,                -- e.g. 'JP Nagar 6th Phase'
  city text not null default 'Bengaluru',
  approx_location extensions.geography(point, 4326),
  status public.listing_status not null default 'draft',
  access_method public.access_method not null default 'host_assisted',
  instant_book boolean not null default true,
  cancellation_policy text not null default 'moderate'
    check (cancellation_policy in ('flexible', 'moderate', 'strict')),
  house_rules text check (char_length(house_rules) <= 2000),
  restrictions text check (char_length(restrictions) <= 1000),
  buffer_minutes int not null default 15 check (buffer_minutes between 0 and 240),
  min_notice_minutes int not null default 30 check (min_notice_minutes between 0 and 10080),
  advance_booking_days int not null default 60 check (advance_booking_days between 1 and 365),
  is_demo boolean not null default false,
  -- Host declarations (step 8)
  declared_owner_or_permitted boolean not null default false,
  declared_accurate boolean not null default false,
  declared_not_public_land boolean not null default false,
  verified_at timestamptz,
  verified_by uuid references auth.users (id),
  rejection_reason text,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index properties_host_idx on public.properties (host_id);
create index properties_status_idx on public.properties (status);
create index properties_approx_gix on public.properties using gist (approx_location);
create trigger properties_updated_at before update on public.properties
  for each row execute function public.set_updated_at();

create table public.property_private (
  property_id uuid primary key references public.properties (id) on delete cascade,
  address_line text not null check (char_length(address_line) between 5 and 300),
  landmark text,
  pincode text check (pincode ~ '^[1-9][0-9]{5}$'),
  location extensions.geography(point, 4326) not null,
  entrance_location extensions.geography(point, 4326),
  entry_instructions text check (char_length(entry_instructions) <= 2000),
  gate_code_hint text check (char_length(gate_code_hint) <= 200),
  emergency_contact_phone text check (emergency_contact_phone ~ '^\+?[0-9]{10,15}$'),
  emergency_procedure text check (char_length(emergency_procedure) <= 1000),
  updated_at timestamptz not null default now()
);
create index property_private_loc_gix on public.property_private using gist (location);
create trigger property_private_updated_at before update on public.property_private
  for each row execute function public.set_updated_at();

-- Keep the public approximate location in sync: snap to a ~0.0015 deg grid (~160 m).
create or replace function public.sync_approx_location()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  update public.properties
     set approx_location = extensions.st_setsrid(extensions.st_makepoint(
           round(extensions.st_x(new.location::extensions.geometry)::numeric / 0.0015) * 0.0015,
           round(extensions.st_y(new.location::extensions.geometry)::numeric / 0.0015) * 0.0015), 4326)::extensions.geography
   where id = new.property_id;
  return new;
end $$;
create trigger property_private_sync_approx after insert or update of location on public.property_private
  for each row execute function public.sync_approx_location();

-- A property may contain several physical spaces. Bookings are per space.
create table public.parking_spaces (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  label text not null default 'Space 1' check (char_length(label) between 1 and 40),
  length_cm int not null check (length_cm between 150 and 1500),
  width_cm int not null check (width_cm between 80 and 600),
  max_height_cm int check (max_height_cm between 100 and 600),
  entrance_width_cm int check (entrance_width_cm between 80 and 1000),
  turning_clearance_cm int check (turning_clearance_cm between 0 and 2000),
  supported_classes public.vehicle_class[] not null default '{hatchback,sedan}',
  covered boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (property_id, label)
);
create index parking_spaces_property_idx on public.parking_spaces (property_id);

create table public.parking_images (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  storage_path text not null,
  kind text not null check (kind in ('space', 'entrance', 'access_route', 'other')),
  caption text,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index parking_images_property_idx on public.parking_images (property_id, sort_order);

create table public.property_facilities (
  property_id uuid primary key references public.properties (id) on delete cascade,
  cctv boolean not null default false,
  security_guard boolean not null default false,
  lighting boolean not null default false,
  ev_charging boolean not null default false,
  weather_protection boolean not null default false,
  independent_access boolean not null default false,
  gated boolean not null default false
);

create table public.property_pricing (
  property_id uuid primary key references public.properties (id) on delete cascade,
  hourly_paise int not null check (hourly_paise between 500 and 100000),
  daily_paise int check (daily_paise between 1000 and 500000),
  weekly_paise int check (weekly_paise between 5000 and 2000000),
  monthly_paise int check (monthly_paise between 10000 and 5000000),
  weekend_hourly_paise int check (weekend_hourly_paise between 500 and 100000),
  min_duration_minutes int not null default 60 check (min_duration_minutes between 30 and 43200),
  max_duration_minutes int not null default 43200 check (max_duration_minutes between 60 and 132480),
  long_stay_discount_bps int not null default 0 check (long_stay_discount_bps between 0 and 5000),
  check (max_duration_minutes >= min_duration_minutes),
  updated_at timestamptz not null default now()
);

-- Recurring weekly windows in local (Asia/Kolkata) wall-clock time.
-- weekday: 0 = Sunday ... 6 = Saturday. end_time <= start_time means the
-- window runs past midnight (overnight).
create table public.availability_schedules (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  start_time time not null,
  end_time time not null,
  created_at timestamptz not null default now(),
  check (start_time <> end_time)
);
create index availability_property_idx on public.availability_schedules (property_id, weekday);

-- One-off exceptions: 'blocked' removes time (holidays, host needs the space),
-- 'open' adds time outside the weekly schedule.
create table public.availability_exceptions (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  kind text not null check (kind in ('blocked', 'open')),
  during tstzrange not null check (not isempty(during)),
  reason text check (char_length(reason) <= 200),
  created_at timestamptz not null default now()
);
create index availability_exceptions_gix on public.availability_exceptions using gist (property_id, during);

create table public.verification_requests (
  id uuid primary key default gen_random_uuid(),
  property_id uuid references public.properties (id) on delete cascade,
  host_id uuid not null references public.hosts (user_id) on delete cascade,
  kind text not null check (kind in ('listing', 'host_identity')),
  -- Paths in the private 'verification' bucket. Deleted after review per retention policy.
  document_paths text[] not null default '{}',
  notes text check (char_length(notes) <= 1000),
  status public.verification_status not null default 'pending',
  reviewer_id uuid references auth.users (id),
  reviewer_notes text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index verification_status_idx on public.verification_requests (status, created_at);

create table public.saved_properties (
  user_id uuid not null references auth.users (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, property_id)
);

-- Hosts may not self-publish: publishing goes through admin verification.
create or replace function public.properties_guard()
returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if tg_op = 'INSERT' then
      if new.status not in ('draft', 'pending_verification') or new.verified_at is not null then
        raise exception 'listings start as draft' using errcode = '42501';
      end if;
      return new;
    end if;
    if new.host_id <> old.host_id
       or new.verified_at is distinct from old.verified_at
       or new.verified_by is distinct from old.verified_by
       or new.is_demo <> old.is_demo then
      raise exception 'cannot change verification fields' using errcode = '42501';
    end if;
    -- Allowed host transitions.
    if new.status <> old.status and not (
         (old.status in ('draft', 'rejected') and new.status = 'pending_verification')
      or (old.status = 'published' and new.status = 'paused')
      or (old.status = 'paused' and new.status = 'published' and old.verified_at is not null)
      or (new.status = 'archived')
      or (old.status = 'pending_verification' and new.status = 'draft')
    ) then
      raise exception 'invalid listing status change % -> %', old.status, new.status
        using errcode = '42501';
    end if;
    if new.status = 'pending_verification' and old.status <> 'pending_verification'
       and not (new.declared_owner_or_permitted and new.declared_accurate and new.declared_not_public_land) then
      raise exception 'all declarations are required before submitting' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
create trigger properties_guard before insert or update on public.properties
  for each row execute function public.properties_guard();
