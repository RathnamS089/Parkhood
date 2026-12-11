-- Reviews, notifications, support, disputes, incidents, AI usage, search analytics.

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  author_id uuid not null references auth.users (id) on delete cascade,
  subject_id uuid not null references auth.users (id) on delete cascade,
  property_id uuid references public.properties (id) on delete cascade,
  direction text not null check (direction in ('driver_to_host', 'host_to_driver')),
  -- driver_to_host: accuracy, accessibility, safety, cleanliness, communication
  -- host_to_driver: punctuality, behaviour, communication, rule_compliance
  ratings jsonb not null,
  overall smallint not null check (overall between 1 and 5),
  comment text check (char_length(comment) <= 1500),
  status text not null default 'published' check (status in ('published', 'reported', 'hidden')),
  created_at timestamptz not null default now(),
  unique (booking_id, direction)
);
create index reviews_property_idx on public.reviews (property_id, created_at desc) where status = 'published';
create index reviews_subject_idx on public.reviews (subject_id);

-- Only genuine completed bookings can be reviewed, by the right party.
create or replace function public.reviews_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = new.booking_id;
  if b.status <> 'completed' then
    raise exception 'only completed bookings can be reviewed' using errcode = '23514';
  end if;
  if new.direction = 'driver_to_host' then
    if new.author_id <> b.driver_id or new.subject_id <> b.host_id then
      raise exception 'review parties do not match booking' using errcode = '42501';
    end if;
    new.property_id := b.property_id;
  else
    if new.author_id <> b.host_id or new.subject_id <> b.driver_id then
      raise exception 'review parties do not match booking' using errcode = '42501';
    end if;
    new.property_id := null;
  end if;
  return new;
end $$;
create trigger reviews_guard before insert on public.reviews
  for each row execute function public.reviews_guard();

create table public.review_reports (
  id bigint generated always as identity primary key,
  review_id uuid not null references public.reviews (id) on delete cascade,
  reporter_id uuid not null references auth.users (id) on delete cascade,
  reason text not null check (char_length(reason) between 3 and 500),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (review_id, reporter_id)
);

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null,
  link text,
  booking_id uuid references public.bookings (id) on delete cascade,
  -- Duplicate prevention for scheduled jobs: e.g. 'reminder:30:<booking_id>'
  dedupe_key text unique,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

create table public.notification_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  push_enabled boolean not null default true,
  email_enabled boolean not null default true,
  sms_enabled boolean not null default false,
  booking_alerts boolean not null default true,
  payment_alerts boolean not null default true,
  marketing boolean not null default false,
  reminder_minutes int[] not null default '{30,1440}',
  updated_at timestamptz not null default now()
);

create table public.device_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('webpush', 'fcm')),
  endpoint text not null unique,
  keys jsonb,
  user_agent text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index device_subscriptions_user_idx on public.device_subscriptions (user_id);

-- Outbox for email/push/SMS with retries.
create table public.notification_jobs (
  id bigint generated always as identity primary key,
  channel text not null check (channel in ('email', 'push', 'sms')),
  user_id uuid references auth.users (id) on delete cascade,
  payload jsonb not null,
  dedupe_key text unique,
  run_after timestamptz not null default now(),
  attempts int not null default 0,
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'skipped')),
  last_error text,
  created_at timestamptz not null default now()
);
create index notification_jobs_due_idx on public.notification_jobs (run_after) where status = 'queued';

-- ---------------------------------------------------------------------------
-- Support, disputes, incidents
-- ---------------------------------------------------------------------------
create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  booking_id uuid references public.bookings (id) on delete set null,
  category text not null check (category in
    ('booking', 'payment', 'access', 'listing', 'account', 'safety', 'other')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  subject text not null check (char_length(subject) between 3 and 150),
  status text not null default 'open' check (status in ('open', 'in_progress', 'waiting_on_user', 'resolved', 'closed')),
  assigned_to uuid references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index support_tickets_user_idx on public.support_tickets (user_id, created_at desc);
create index support_tickets_status_idx on public.support_tickets (status, priority);

create table public.support_messages (
  id bigint generated always as identity primary key,
  ticket_id uuid not null references public.support_tickets (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null,
  is_staff boolean not null default false,
  is_ai boolean not null default false,
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index support_messages_ticket_idx on public.support_messages (ticket_id, created_at);

create table public.disputes (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  raised_by uuid not null references auth.users (id),
  reason text not null check (reason in
    ('host_no_show', 'gate_closed', 'space_occupied', 'vehicle_does_not_fit', 'wrong_space',
     'overstay', 'damage', 'overcharge', 'other')),
  description text not null check (char_length(description) between 10 and 3000),
  status text not null default 'open' check (status in ('open', 'investigating', 'resolved', 'rejected')),
  resolution text,
  refund_paise int check (refund_paise >= 0),
  resolved_by uuid references auth.users (id),
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create index disputes_booking_idx on public.disputes (booking_id);

create table public.incident_reports (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid references public.bookings (id) on delete set null,
  reporter_id uuid not null references auth.users (id),
  kind text not null check (kind in
    ('gate_closed', 'host_unavailable', 'space_occupied', 'vehicle_does_not_fit', 'wrong_space',
     'damage', 'safety', 'other')),
  description text not null check (char_length(description) between 5 and 3000),
  photo_paths text[] not null default '{}',
  status text not null default 'open' check (status in ('open', 'acknowledged', 'resolved')),
  created_at timestamptz not null default now()
);
create index incident_reports_booking_idx on public.incident_reports (booking_id);

-- ---------------------------------------------------------------------------
-- AI usage + search analytics
-- ---------------------------------------------------------------------------
create table public.ai_usage (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete set null,
  feature text not null check (feature in ('listing_assistant', 'search', 'pricing', 'support')),
  model text not null,
  input_tokens int,
  output_tokens int,
  success boolean not null,
  error text,
  created_at timestamptz not null default now()
);
create index ai_usage_user_idx on public.ai_usage (user_id, created_at desc);

-- Search analytics, stored without user ids: destination rounded to ~1 km.
create table public.search_events (
  id bigint generated always as identity primary key,
  query_text text,
  destination extensions.geography(point, 4326),
  starts_at timestamptz,
  ends_at timestamptz,
  vehicle_class public.vehicle_class,
  result_count int not null,
  created_at timestamptz not null default now()
);
create index search_events_created_idx on public.search_events (created_at desc);
create index search_events_dest_gix on public.search_events using gist (destination);
