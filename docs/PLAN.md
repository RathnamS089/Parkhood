# ParkFee: architecture and implementation plan

ParkFee is a peer-to-peer parking marketplace for Bengaluru (pilot: JP Nagar). Homeowners rent unused private parking by the hour, day, week or month; drivers discover, book, pay for, navigate to, check in to and check out of a space.

Hackathon context: Merry Shipmas Bengaluru. Kickoff Fri 11 Dec 2026, build day Sat 12 Dec, shipping until Sun 20 Dec. The goal is real users before Christmas, so each phase ends deployable, and the core loop (list → verify → search → book → pay → check in → check out) is prioritised over breadth.

## 1. Architecture

```
Browser / installed PWA (Next.js App Router, React 19, Tailwind 4)
   │  fetch /api/*  (JSON, Zod-validated, same-origin checked)
   ▼
Next.js server on Vercel
   ├─ src/proxy.ts          refreshes Supabase session cookie, gates app routes
   ├─ src/app/api/**        REST route handlers (user-scoped client => RLS applies)
   ├─ service-role client   only for privileged server work (payments, webhooks, admin)
   └─ cron routes           hold expiry, reminders, notification outbox (Vercel Cron)
   │
   ▼
Supabase
   ├─ Postgres 15+ with PostGIS, btree_gist, pgcrypto
   ├─ Auth (email+password, Google OAuth, phone OTP when an SMS provider is set)
   ├─ Storage (listing photos public; verification + arrival photos private)
   └─ Realtime (booking status + notifications)

External: Google Maps (Places, Maps JS, Directions) · Razorpay (Orders, Checkout, Webhooks, Refunds, Route)
          Gemini (listing assistant, NL search, pricing, support) · Resend (email) · Web Push / FCM
```

### Key decisions

| Decision | Why |
| --- | --- |
| Double booking is blocked by a Postgres **GiST exclusion constraint** on `(space_id, [starts_at, blocked_until))` for every booking in a blocking state | The database, not the app, guarantees no overlap, including under concurrent requests. Tested with 8 simultaneous inserts: exactly one wins. |
| An unpaid **hold is a booking in `payment_pending` with `hold_expires_at`** (no separate holds table) | One constraint covers holds and confirmed bookings. Expired holds are flipped to `expired` by a cron sweep and lazily inside the booking transaction before a new insert. |
| `blocked_until = ends_at + buffer` maintained by trigger | `timestamptz + interval` is not immutable, so it can't be an index expression. |
| Explicit **state machine table** (`booking_transitions`) enforced by trigger, with every change logged to `booking_events` | Invalid transitions fail at the DB; the admin can inspect the whole lifecycle. |
| Public listing data in `properties` (with `approx_location` snapped to a ~160 m grid); exact address, coordinates and entry instructions in `property_private` | Row Level Security is per row, so sensitive columns live in a separate table readable only by the host, admins, and drivers holding a confirmed booking. |
| Clients can **read** bookings/payments/earnings for their own rows but never **write** them | All money and booking state changes go through server routes in transactions. |
| Admin role only grantable by the service role / SQL editor | Never selectable at signup; signup metadata is ignored for roles (tested). |
| Money in integer paise; times as `timestamptz`, displayed in Asia/Kolkata | No float rounding; no timezone drift. |
| Next.js 16 `cacheComponents` off | Nearly every page is per-user; classic dynamic rendering is simpler and avoids accidental caching of private data. |
| In-memory rate limiter for now | Good enough for one region on the pilot; swap to Upstash Redis in Phase 8. |

### Booking engine (Phase 4 detail)

1. `POST /api/bookings/quote` validates the window against weekly schedules, exceptions, min notice, advance limit, min/max duration, and vehicle fit; returns a price breakdown.
2. `POST /api/bookings` runs one SQL function in a transaction: expire stale holds for the property, pick the first compatible free space, insert a `payment_pending` booking with `hold_expires_at = now() + hold_minutes`. A `23P01` exclusion violation means "just taken": the API tries the next space, then returns 409 with alternatives.
3. `POST /api/payments/order` creates a Razorpay order server-side for the snapshot total.
4. Checkout returns `razorpay_payment_id/order_id/signature`; `POST /api/payments/verify` checks the HMAC and confirms the booking. The webhook (`payment.captured`, `payment.failed`, `refund.processed`) is the source of truth and is idempotent by event id (`payment_webhook_events`). If payment succeeds after the hold expired and the slot was re-taken, the payment is refunded automatically and the driver is told.
5. Confirmation creates `host_earnings` (gross, commission, net) and queues notifications.

Price example (commission configurable in `platform_config.commission_bps`): parking fee ₹100 → commission ₹15 → host ₹85. GST on the commission is shown separately where applicable.

## 2. Data model (migrations in `supabase/migrations`)

- **Identity**: `profiles`, `user_roles`, `hosts`, `vehicles`, `consent_records`, `platform_config`, `audit_logs`
- **Marketplace**: `properties`, `property_private`, `parking_spaces`, `parking_images`, `property_facilities`, `property_pricing`, `availability_schedules`, `availability_exceptions`, `verification_requests`, `saved_properties`
- **Bookings and money**: `bookings` (holds included), `booking_transitions`, `booking_events`, `booking_extensions`, `parking_sessions`, `access_credentials` (hashed OTP/QR, single use), `payments`, `payment_webhook_events`, `refunds`, `host_earnings`, `payouts`
- **Trust and ops**: `reviews` (only after `completed`, one per side), `review_reports`, `notifications` (dedupe key), `notification_preferences`, `device_subscriptions`, `notification_jobs` (outbox with retries), `support_tickets`, `support_messages`, `disputes`, `incident_reports`, `ai_usage`, `search_events`
- **Storage buckets**: `listing-photos` (public), `avatars` (public), `verification` (private), `arrival-photos` (private). Paths start with the owner's user id.

## 3. Phases and status

Legend: ✅ done · 🔜 next · ⏳ later

### Phase 1: Foundation ✅
- Next.js 16 app, Tailwind 4 design tokens in a riso-poster style (paper, ink, blue, orange, sun; see THIRD_PARTY_NOTICES.md), light/dark/system theme saved to the profile
- Full database schema, RLS on every table, storage policies, exclusion constraint, state machine
- Auth: email+password with verification, Google sign-in (flag), phone OTP (flag), forgot/reset password, PKCE callback, token-hash confirm, POST-only sign-out, safe `next` redirects
- Onboarding with terms consent records, phone, first vehicle
- Roles: driver by default, self-service host via `become_host()`, admin only via SQL
- Driver/Host mode switch with mode-specific mobile bottom nav and desktop nav
- Vehicles CRUD, settings (appearance, account, password, connected providers, notification prefs, browser permission states with honest instructions, privacy visibility, data export, account deletion/anonymisation, host preferences)
- Landing page (no fabricated stats or testimonials), legal drafts, help page, host intro, host dashboard and admin overview with live counts
- Tests: 14 database tests (RLS, roles, verification gating, address privacy, overlap, buffers, concurrency, hold expiry, transitions, reviews) and 5 unit tests

### Phase 2: Host marketplace 🔜
- 9-step listing wizard (location with Maps pin + entrance, spaces and dimensions, photos to Storage, facilities, weekly availability + exceptions + buffer, pricing, access configuration, declarations, preview and submit)
- Gemini listing assistant: title, description, visible features, obstacles, narrow-entrance flag, missing photos. Suggestions are editable and never certify dimensions, safety or ownership
- Verification requests with private documents; admin approve/reject queue; audit log entries
- Availability calendar with "host cannot silently invalidate confirmed bookings" check
- Demo seed: sample host/driver/admin and clearly labelled demo listings in JP Nagar, Jayanagar, BTM Layout, Koramangala, HSR Layout

### Phase 3: Driver marketplace ⏳
Map + list search with price markers, destination geocoding, PostGIS distance from destination, walking directions, all filters, details page with approximate location, saved spaces.

### Phase 4: Booking and payments ⏳
As above, plus cancellation policy engine, refunds, receipts, reconciliation job.

### Phase 5: Physical operations ⏳
OTP check-in (hashed, expiring, attempt-limited), signed single-use QR, self check-in with optional location and photo, check-out, extensions (re-checked against the exclusion constraint), overstay detection, incident reports, offline fallback (cached confirmation + OTP shown offline).

### Phase 6: Platform management ⏳
Earnings and payouts (Razorpay Route when approved), notification outbox (email via Resend, web push), reminders, ratings, admin tools, support tickets, disputes.

### Phase 7: Intelligence ⏳
NL search → structured params (Gemini) → real DB query + deterministic ranking; pricing assistant with transparent rule-based fallback; support assistant scoped to the user's own data; demand heatmap from `search_events` and bookings.

### Phase 8: Production readiness ⏳
Playwright E2E for the full acceptance flow, security review, Redis rate limiting, PWA (manifest, service worker, offline page, install guidance), accessibility pass, deployment docs.

## 4. Credentials the team must supply

| Service | Needed for | Cost / approval |
| --- | --- | --- |
| Supabase | Everything (DB, auth, storage) | Free tier is enough for the pilot; free projects pause after a period of inactivity |
| Google Cloud OAuth client | Google sign-in | Free |
| Google Maps Platform | Map, Places autocomplete, directions | Needs billing enabled; monthly free usage credit |
| Razorpay | Payments | Test mode is free and immediate; live mode needs KYC/business verification. Route (marketplace settlements) needs separate activation |
| Gemini API | AI features | Free tier with rate limits; paid beyond that |
| Resend | Transactional email | Free tier; needs a verified sending domain |
| Web Push (VAPID) | Push notifications | Free; iOS needs the app installed to the home screen |
| SMS provider via Supabase (Twilio/MessageBird/etc.) | Phone OTP | Paid per SMS; Indian SMS needs DLT registration |
| Vercel | Hosting + cron | Hobby plan is non-commercial; Pro for a commercial launch |

Check each provider's current pricing before launch; these terms change.

## 5. Production launch prerequisites (not code)
Legal review of all policy drafts, Razorpay live + Route approval, insurance arrangement, confirmation of residential-parking rules for pilot societies, DPDP Act privacy review, support staffing for the disputes queue.
