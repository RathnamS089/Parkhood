-- ParkFee booking engine + payments ledger.
-- Double-booking is prevented by a GiST exclusion constraint on
-- (space_id, [starts_at, blocked_until)) for every booking in a "blocking"
-- state. An unpaid hold is a booking in 'payment_pending' with hold_expires_at.

create type public.booking_status as enum (
  'pending_approval', 'payment_pending', 'confirmed', 'checked_in', 'active',
  'extension_requested', 'completed', 'cancelled', 'expired', 'no_show',
  'overstayed', 'disputed', 'refund_pending', 'refunded'
);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
  property_id uuid not null references public.properties (id),
  space_id uuid not null references public.parking_spaces (id),
  host_id uuid not null references public.hosts (user_id),
  driver_id uuid not null references auth.users (id),
  vehicle_id uuid references public.vehicles (id) on delete set null,
  vehicle_snapshot jsonb not null default '{}',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  buffer_minutes int not null default 0 check (buffer_minutes between 0 and 240),
  -- ends_at + buffer, maintained by trigger (tstz + interval is not immutable,
  -- so it cannot be a generated column / index expression).
  blocked_until timestamptz not null,
  status public.booking_status not null default 'payment_pending',
  hold_expires_at timestamptz,
  -- Price snapshot (paise)
  parking_fee_paise int not null check (parking_fee_paise >= 0),
  service_fee_paise int not null default 0 check (service_fee_paise >= 0),
  tax_paise int not null default 0 check (tax_paise >= 0),
  total_paise int not null check (total_paise >= 0),
  commission_paise int not null check (commission_paise >= 0),
  host_payout_paise int not null check (host_payout_paise >= 0),
  price_breakdown jsonb not null default '{}',
  cancellation_policy text not null default 'moderate',
  cancelled_by text check (cancelled_by in ('driver', 'host', 'admin', 'system')),
  cancel_reason text,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (blocked_until >= ends_at),
  check (total_paise = parking_fee_paise + service_fee_paise + tax_paise),
  check (host_payout_paise + commission_paise = parking_fee_paise)
);

create or replace function public.booking_is_blocking(s public.booking_status)
returns boolean language sql immutable as $$
  select s in ('pending_approval', 'payment_pending', 'confirmed', 'checked_in',
               'active', 'extension_requested', 'overstayed');
$$;

alter table public.bookings add constraint bookings_no_overlap
  exclude using gist (
    space_id with =,
    tstzrange(starts_at, blocked_until, '[)') with &&
  ) where (status in ('pending_approval', 'payment_pending', 'confirmed', 'checked_in',
                      'active', 'extension_requested', 'overstayed'));

create index bookings_driver_idx on public.bookings (driver_id, starts_at desc);
create index bookings_host_idx on public.bookings (host_id, starts_at desc);
create index bookings_property_idx on public.bookings (property_id, starts_at);
create index bookings_status_idx on public.bookings (status);
create index bookings_hold_idx on public.bookings (hold_expires_at)
  where status in ('payment_pending', 'pending_approval');

create or replace function public.bookings_before_write()
returns trigger language plpgsql as $$
begin
  new.blocked_until := new.ends_at + make_interval(mins => new.buffer_minutes);
  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;
  return new;
end $$;
create trigger bookings_before_write before insert or update on public.bookings
  for each row execute function public.bookings_before_write();

-- Explicit state machine. Every status change must be in this table.
create table public.booking_transitions (
  from_status public.booking_status not null,
  to_status public.booking_status not null,
  primary key (from_status, to_status)
);
insert into public.booking_transitions values
  ('pending_approval', 'payment_pending'),
  ('pending_approval', 'cancelled'),
  ('pending_approval', 'expired'),
  ('payment_pending', 'confirmed'),
  ('payment_pending', 'cancelled'),
  ('payment_pending', 'expired'),
  ('confirmed', 'checked_in'),
  ('confirmed', 'active'),
  ('confirmed', 'cancelled'),
  ('confirmed', 'no_show'),
  ('confirmed', 'refund_pending'),
  ('confirmed', 'disputed'),
  ('checked_in', 'active'),
  ('checked_in', 'completed'),
  ('checked_in', 'disputed'),
  ('active', 'extension_requested'),
  ('active', 'completed'),
  ('active', 'overstayed'),
  ('active', 'disputed'),
  ('extension_requested', 'active'),
  ('extension_requested', 'overstayed'),
  ('extension_requested', 'completed'),
  ('overstayed', 'completed'),
  ('overstayed', 'disputed'),
  ('completed', 'disputed'),
  ('no_show', 'disputed'),
  ('cancelled', 'refund_pending'),
  ('disputed', 'completed'),
  ('disputed', 'refund_pending'),
  ('disputed', 'cancelled'),
  ('refund_pending', 'refunded'),
  ('refund_pending', 'cancelled');

create table public.booking_events (
  id bigint generated always as identity primary key,
  booking_id uuid not null references public.bookings (id) on delete cascade,
  from_status public.booking_status,
  to_status public.booking_status not null,
  actor_id uuid,
  note text,
  created_at timestamptz not null default now()
);
create index booking_events_booking_idx on public.booking_events (booking_id, created_at);

create or replace function public.bookings_transition_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.status not in ('pending_approval', 'payment_pending') and auth.uid() is not null then
      raise exception 'bookings must start as a hold' using errcode = '42501';
    end if;
    insert into public.booking_events (booking_id, from_status, to_status, actor_id)
    values (new.id, null, new.status, auth.uid());
    return new;
  end if;
  if new.status <> old.status then
    if not exists (select 1 from public.booking_transitions
                   where from_status = old.status and to_status = new.status) then
      raise exception 'invalid booking transition % -> %', old.status, new.status
        using errcode = '23514';
    end if;
    insert into public.booking_events (booking_id, from_status, to_status, actor_id)
    values (new.id, old.status, new.status, auth.uid());
  end if;
  return new;
end $$;
create trigger bookings_transition_guard after insert or update of status on public.bookings
  for each row execute function public.bookings_transition_guard();

create table public.booking_extensions (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  previous_ends_at timestamptz not null,
  requested_ends_at timestamptz not null,
  status text not null default 'requested'
    check (status in ('requested', 'payment_pending', 'approved', 'rejected', 'expired')),
  extra_parking_fee_paise int not null default 0,
  extra_total_paise int not null default 0,
  created_at timestamptz not null default now(),
  check (requested_ends_at > previous_ends_at)
);
create index booking_extensions_booking_idx on public.booking_extensions (booking_id);

create table public.parking_sessions (
  booking_id uuid primary key references public.bookings (id) on delete cascade,
  check_in_method text check (check_in_method in ('otp', 'qr', 'self_service', 'host_manual')),
  checked_in_at timestamptz,
  check_in_location extensions.geography(point, 4326),
  check_in_distance_m int,
  arrival_photo_path text,
  checked_out_at timestamptz,
  checkout_confirmed_by_host_at timestamptz,
  overstay_minutes int not null default 0,
  host_reported_discrepancy text,
  updated_at timestamptz not null default now()
);

-- OTP / QR secrets are stored hashed. QR tokens carry a nonce that can be
-- consumed exactly once (replay protection).
create table public.access_credentials (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  kind text not null check (kind in ('otp', 'qr')),
  secret_hash text not null,
  valid_from timestamptz not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  failed_attempts int not null default 0,
  created_at timestamptz not null default now(),
  check (expires_at > valid_from)
);
create index access_credentials_booking_idx on public.access_credentials (booking_id, kind);

-- ---------------------------------------------------------------------------
-- Payments
-- ---------------------------------------------------------------------------
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id),
  extension_id uuid references public.booking_extensions (id),
  purpose text not null default 'booking' check (purpose in ('booking', 'extension', 'overstay')),
  provider text not null default 'razorpay' check (provider in ('razorpay', 'sandbox')),
  provider_order_id text not null unique,
  provider_payment_id text unique,
  amount_paise int not null check (amount_paise > 0),
  currency text not null default 'INR',
  status text not null default 'created'
    check (status in ('created', 'authorized', 'captured', 'failed', 'refunded', 'partially_refunded')),
  method text,
  failure_reason text,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index payments_booking_idx on public.payments (booking_id);
create trigger payments_updated_at before update on public.payments
  for each row execute function public.set_updated_at();

-- Webhook idempotency: each provider event id is processed once.
create table public.payment_webhook_events (
  event_id text primary key,
  provider text not null,
  event_type text not null,
  payload jsonb not null,
  processed_at timestamptz,
  error text,
  received_at timestamptz not null default now()
);

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments (id),
  booking_id uuid not null references public.bookings (id),
  provider_refund_id text unique,
  amount_paise int not null check (amount_paise > 0),
  reason text,
  status text not null default 'pending' check (status in ('pending', 'processed', 'failed')),
  initiated_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index refunds_booking_idx on public.refunds (booking_id);

create table public.payouts (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.hosts (user_id),
  amount_paise int not null check (amount_paise > 0),
  provider_transfer_id text unique,
  status text not null default 'pending' check (status in ('pending', 'processing', 'processed', 'failed', 'reversed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index payouts_host_idx on public.payouts (host_id, created_at desc);

create table public.host_earnings (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.bookings (id),
  host_id uuid not null references public.hosts (user_id),
  gross_paise int not null,
  commission_paise int not null,
  adjustments_paise int not null default 0,
  net_paise int not null,
  status text not null default 'pending'
    check (status in ('pending', 'eligible', 'in_payout', 'paid', 'reversed')),
  payout_id uuid references public.payouts (id),
  eligible_at timestamptz,
  created_at timestamptz not null default now(),
  check (net_paise = gross_paise - commission_paise + adjustments_paise)
);
create index host_earnings_host_idx on public.host_earnings (host_id, status);
