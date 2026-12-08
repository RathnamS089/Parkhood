-- ParkFee foundation: extensions, enums, identity, roles, configuration, audit.
-- All money is stored in paise (integer). All timestamps are timestamptz (UTC);
-- the UI renders them in Asia/Kolkata.

create extension if not exists postgis with schema extensions;
create extension if not exists btree_gist with schema extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists citext with schema extensions;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.app_role as enum ('driver', 'host', 'admin');
create type public.app_mode as enum ('driver', 'host');
create type public.vehicle_class as enum ('two_wheeler', 'hatchback', 'sedan', 'suv', 'muv');
create type public.verification_status as enum ('not_started', 'pending', 'approved', 'rejected');

-- ---------------------------------------------------------------------------
-- Generic helpers
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text check (char_length(full_name) between 1 and 120),
  email extensions.citext,
  phone text check (phone ~ '^\+?[0-9]{10,15}$'),
  avatar_url text,
  active_mode public.app_mode not null default 'driver',
  driver_onboarded_at timestamptz,
  host_onboarded_at timestamptz,
  terms_accepted_at timestamptz,
  terms_version text,
  theme text not null default 'system' check (theme in ('light', 'dark', 'system')),
  profile_visibility text not null default 'bookings_only'
    check (profile_visibility in ('public', 'bookings_only')),
  deletion_requested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Roles. 'driver' and 'host' are self-service; 'admin' is only ever granted
-- by the service role (see grant_admin in seed / ops docs), never by signup.
-- ---------------------------------------------------------------------------
create table public.user_roles (
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.app_role not null,
  granted_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  primary key (user_id, role)
);

create or replace function public.has_role(p_role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles where user_id = auth.uid() and role = p_role
  );
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role('admin');
$$;

-- New auth user -> profile + driver role. Metadata from the client is
-- untrusted: only the display name is copied, and roles are hard-coded.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    nullif(left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''), 120), ''),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;
  insert into public.user_roles (user_id, role) values (new.id, 'driver')
  on conflict do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Self-service: become a host (adds the 'host' role and a hosts row).
create table public.hosts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  verification_status public.verification_status not null default 'not_started',
  -- Razorpay Route linked account id; set server-side only.
  payout_account_id text,
  payout_account_status text not null default 'not_connected'
    check (payout_account_status in ('not_connected', 'pending', 'active', 'suspended')),
  auto_accept boolean not null default true,
  default_cancellation_policy text not null default 'moderate'
    check (default_cancellation_policy in ('flexible', 'moderate', 'strict')),
  vacation_mode boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger hosts_updated_at before update on public.hosts
  for each row execute function public.set_updated_at();

create or replace function public.become_host()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  insert into public.user_roles (user_id, role) values (auth.uid(), 'host')
  on conflict do nothing;
  insert into public.hosts (user_id) values (auth.uid())
  on conflict do nothing;
end $$;

-- Mode switch. Host mode requires the host role.
create or replace function public.set_active_mode(p_mode public.app_mode)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_mode = 'host' and not public.has_role('host') then
    raise exception 'host role required' using errcode = '42501';
  end if;
  update public.profiles set active_mode = p_mode where id = auth.uid();
end $$;

-- Guard: users may not edit privileged profile columns directly.
create or replace function public.profiles_guard()
returns trigger language plpgsql as $$
begin
  -- auth.uid() is null for the service role and for migrations/seeds.
  if auth.uid() is not null then
    if new.id <> old.id or new.email is distinct from old.email then
      raise exception 'cannot change id or email directly' using errcode = '42501';
    end if;
    if new.active_mode = 'host' and old.active_mode <> 'host' and not public.has_role('host') then
      raise exception 'host role required' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.profiles_guard();

-- ---------------------------------------------------------------------------
-- Vehicles
-- ---------------------------------------------------------------------------
create table public.vehicles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  vehicle_class public.vehicle_class not null,
  registration_number text not null
    check (registration_number ~ '^[A-Z0-9-]{4,15}$'),
  make_model text not null check (char_length(make_model) between 1 and 80),
  length_cm int check (length_cm between 100 and 700),
  width_cm int check (width_cm between 50 and 300),
  height_cm int check (height_cm between 80 and 400),
  is_ev boolean not null default false,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, registration_number)
);
create index vehicles_owner_idx on public.vehicles (owner_id);
create unique index vehicles_one_default on public.vehicles (owner_id) where is_default;
create trigger vehicles_updated_at before update on public.vehicles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Platform configuration (commission, hold durations, legal doc versions...)
-- ---------------------------------------------------------------------------
create table public.platform_config (
  key text primary key,
  value jsonb not null,
  description text,
  updated_by uuid references auth.users (id),
  updated_at timestamptz not null default now()
);
insert into public.platform_config (key, value, description) values
  ('commission_bps', '1500', 'Platform commission in basis points of the parking fee (1500 = 15%)'),
  ('gst_bps_on_commission', '1800', 'GST in basis points charged on the platform commission'),
  ('hold_minutes', '10', 'How long an unpaid booking hold blocks a space'),
  ('approval_hours', '6', 'How long a host has to approve a request-to-book'),
  ('terms_version', '"2026-12-08"', 'Current Terms and Privacy version users must accept'),
  ('min_booking_minutes', '30', 'Platform-wide minimum booking length');

create or replace function public.config_int(p_key text, p_default int)
returns int language sql stable security definer set search_path = public as $$
  select coalesce((select (value #>> '{}')::int from public.platform_config where key = p_key), p_default);
$$;

-- ---------------------------------------------------------------------------
-- Consent + audit
-- ---------------------------------------------------------------------------
create table public.consent_records (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  consent_type text not null check (consent_type in
    ('terms', 'privacy', 'host_agreement', 'marketing', 'location', 'push')),
  version text not null,
  granted boolean not null,
  created_at timestamptz not null default now()
);
create index consent_user_idx on public.consent_records (user_id, consent_type, created_at desc);

create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}',
  ip inet,
  created_at timestamptz not null default now()
);
create index audit_entity_idx on public.audit_logs (entity_type, entity_id);
create index audit_created_idx on public.audit_logs (created_at desc);
