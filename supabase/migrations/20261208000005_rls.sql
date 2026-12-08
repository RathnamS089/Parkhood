-- Row Level Security. Default deny: every table has RLS enabled; anything not
-- granted by a policy below is unavailable to anon/authenticated clients.
-- Financial writes, booking state changes and verification decisions happen
-- only on the server (service role) or via SECURITY DEFINER functions.

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

create or replace function public.is_property_host(p_property_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.properties where id = p_property_id and host_id = auth.uid());
$$;

-- Driver holds a live, paid booking at this property.
create or replace function public.has_access_to_property(p_property_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.bookings
     where property_id = p_property_id and driver_id = auth.uid()
       and status in ('confirmed', 'checked_in', 'active', 'extension_requested', 'overstayed')
       and ends_at > now() - interval '2 hours'
  );
$$;

create or replace function public.is_booking_party(p_booking_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.bookings
     where id = p_booking_id and (driver_id = auth.uid() or host_id = auth.uid())
  );
$$;

-- Profiles ------------------------------------------------------------------
create policy profiles_self_select on public.profiles for select using (id = auth.uid() or public.is_admin());
create policy profiles_self_update on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

-- Public, minimal host/driver card (first name + avatar) for listings and reviews.
create or replace view public.public_profiles with (security_invoker = false) as
  select id, split_part(coalesce(full_name, 'ParkFee user'), ' ', 1) as display_name, avatar_url, created_at
    from public.profiles where deletion_requested_at is null;
grant select on public.public_profiles to anon, authenticated;

-- Roles / hosts ---------------------------------------------------------------
create policy user_roles_self_select on public.user_roles for select using (user_id = auth.uid() or public.is_admin());
-- No insert/update/delete policy: roles change only via become_host() or service role.

create policy hosts_self_select on public.hosts for select using (user_id = auth.uid() or public.is_admin());
create policy hosts_self_update on public.hosts for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create or replace function public.hosts_guard()
returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.verification_status <> old.verification_status
       or new.payout_account_id is distinct from old.payout_account_id
       or new.payout_account_status <> old.payout_account_status then
      raise exception 'cannot change verification or payout fields' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger hosts_guard before update on public.hosts for each row execute function public.hosts_guard();

-- Vehicles ------------------------------------------------------------------
create policy vehicles_owner_all on public.vehicles for all
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy vehicles_admin_select on public.vehicles for select using (public.is_admin());

-- Config / consent / audit ------------------------------------------------------
create policy platform_config_read on public.platform_config for select using (true);
create policy consent_self on public.consent_records for select using (user_id = auth.uid() or public.is_admin());
create policy consent_self_insert on public.consent_records for insert with check (user_id = auth.uid());
create policy audit_admin_select on public.audit_logs for select using (public.is_admin());

-- Listings ------------------------------------------------------------------
create policy properties_public_read on public.properties for select
  using (status = 'published' or host_id = auth.uid() or public.is_admin());
create policy properties_host_insert on public.properties for insert
  with check (host_id = auth.uid() and public.has_role('host'));
create policy properties_host_update on public.properties for update
  using (host_id = auth.uid() or public.is_admin()) with check (host_id = auth.uid() or public.is_admin());
create policy properties_host_delete on public.properties for delete
  using (host_id = auth.uid() and status in ('draft', 'rejected'));

create policy property_private_read on public.property_private for select
  using (public.is_property_host(property_id) or public.is_admin() or public.has_access_to_property(property_id));
create policy property_private_host_write on public.property_private for all
  using (public.is_property_host(property_id)) with check (public.is_property_host(property_id));

-- Child tables of a listing: public read when the listing is visible, host write.
do $$
declare t text;
begin
  foreach t in array array['parking_spaces', 'parking_images', 'property_facilities',
                           'property_pricing', 'availability_schedules', 'availability_exceptions'] loop
    execute format($f$
      create policy %1$s_read on public.%1$I for select using (
        exists (select 1 from public.properties p where p.id = property_id
                 and (p.status = 'published' or p.host_id = auth.uid() or public.is_admin())));
      create policy %1$s_host_write on public.%1$I for all
        using (public.is_property_host(property_id)) with check (public.is_property_host(property_id));
    $f$, t);
  end loop;
end $$;

create policy verification_host_read on public.verification_requests for select
  using (host_id = auth.uid() or public.is_admin());
create policy verification_host_insert on public.verification_requests for insert
  with check (host_id = auth.uid() and status = 'pending' and reviewer_id is null);

create policy saved_self on public.saved_properties for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Bookings: read-only to the two parties and admins. Writes happen through
-- server routes using the service role, inside transactions.
create policy bookings_party_read on public.bookings for select
  using (driver_id = auth.uid() or host_id = auth.uid() or public.is_admin());
create policy booking_events_party_read on public.booking_events for select
  using (public.is_booking_party(booking_id) or public.is_admin());
create policy booking_transitions_read on public.booking_transitions for select using (true);
create policy booking_extensions_party_read on public.booking_extensions for select
  using (public.is_booking_party(booking_id) or public.is_admin());
create policy parking_sessions_party_read on public.parking_sessions for select
  using (public.is_booking_party(booking_id) or public.is_admin());
-- access_credentials: no client policy at all (hashes stay server-side).

create policy payments_party_read on public.payments for select
  using (public.is_booking_party(booking_id) or public.is_admin());
create policy refunds_party_read on public.refunds for select
  using (public.is_booking_party(booking_id) or public.is_admin());
create policy host_earnings_host_read on public.host_earnings for select
  using (host_id = auth.uid() or public.is_admin());
create policy payouts_host_read on public.payouts for select
  using (host_id = auth.uid() or public.is_admin());
-- payment_webhook_events: service role only.

-- Trust ---------------------------------------------------------------------
create policy reviews_public_read on public.reviews for select
  using (status = 'published' or author_id = auth.uid() or subject_id = auth.uid() or public.is_admin());
create policy reviews_author_insert on public.reviews for insert
  with check (author_id = auth.uid() and status = 'published');
create policy review_reports_insert on public.review_reports for insert with check (reporter_id = auth.uid());
create policy review_reports_admin on public.review_reports for select using (public.is_admin() or reporter_id = auth.uid());

-- Notifications ---------------------------------------------------------------
create policy notifications_self_read on public.notifications for select using (user_id = auth.uid());
create policy notifications_self_mark on public.notifications for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy notif_prefs_self on public.notification_preferences for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy device_subs_self on public.device_subscriptions for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Support / disputes / incidents ------------------------------------------------
create policy tickets_self_read on public.support_tickets for select using (user_id = auth.uid() or public.is_admin());
create policy tickets_self_insert on public.support_tickets for insert
  with check (user_id = auth.uid() and status = 'open' and assigned_to is null);
create policy support_messages_read on public.support_messages for select using (
  exists (select 1 from public.support_tickets t where t.id = ticket_id and (t.user_id = auth.uid() or public.is_admin())));
create policy support_messages_insert on public.support_messages for insert with check (
  author_id = auth.uid() and is_staff = false and is_ai = false
  and exists (select 1 from public.support_tickets t where t.id = ticket_id and t.user_id = auth.uid()));

create policy disputes_party_read on public.disputes for select
  using (public.is_booking_party(booking_id) or public.is_admin());
create policy disputes_party_insert on public.disputes for insert
  with check (raised_by = auth.uid() and public.is_booking_party(booking_id) and status = 'open');
create policy incidents_party_read on public.incident_reports for select
  using (reporter_id = auth.uid() or (booking_id is not null and public.is_booking_party(booking_id)) or public.is_admin());
create policy incidents_insert on public.incident_reports for insert
  with check (reporter_id = auth.uid() and (booking_id is null or public.is_booking_party(booking_id)));

create policy ai_usage_self_read on public.ai_usage for select using (user_id = auth.uid() or public.is_admin());
create policy search_events_admin on public.search_events for select using (public.is_admin());

-- Function execution: helpers are callable; privileged ones are revoked from anon.
revoke execute on function public.become_host() from anon;
revoke execute on function public.set_active_mode(public.app_mode) from anon;
