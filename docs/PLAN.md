# ParkFee: architecture and implementation plan

ParkFee is a peer-to-peer parking marketplace for Bengaluru (pilot: JP Nagar). Homeowners rent unused private parking by the hour, day, week or month; drivers discover, book, navigate to, check in to (paying the owner in cash) and check out of a space.

Hackathon context: Merry Shipmas Bengaluru. Kickoff Fri 11 Dec 2026, build day Sat 12 Dec, shipping until Sun 20 Dec. The goal is real users before Christmas, so each phase ends deployable, and the core loop (list → verify → search → book → check in and pay cash → check out) is prioritised over breadth.

## 1. Architecture

```
Browser / installed PWA (Next.js App Router, React 19, Tailwind 4)
   │  fetch /api/*  (JSON, Zod-validated, same-origin checked)
   ▼
Next.js server on Vercel
   ├─ frontend/proxy.ts     refreshes Supabase session cookie, gates app routes
   ├─ frontend/app/api/**   route files, each re-exporting its handler from backend/routes/api/**
   ├─ backend/routes/**     REST route handler logic (user-scoped client => RLS applies)
   ├─ service-role client   only for privileged server work (bookings, owner actions, admin)
   └─ cron routes           hold expiry, reminders, notification outbox (Vercel Cron)
   │
   ▼
Supabase
   ├─ Postgres 15+ with PostGIS, btree_gist, pgcrypto
   ├─ Auth (email+password, Google OAuth, phone OTP when an SMS provider is set)
   ├─ Storage (listing photos public; verification + arrival photos private)
   └─ Realtime (booking status + notifications)

External: Google Maps (Places, Maps JS, Directions). No payment gateway: drivers pay owners in cash on arrival (2026-12-15, [cash-payments.md](cash-payments.md)).
          Gemini (listing assistant, NL search, pricing, support) · Resend (email) · Web Push / FCM
```

### Key decisions

| Decision | Why |
| --- | --- |
| Double booking is blocked by a Postgres **GiST exclusion constraint** on `(space_id, [starts_at, blocked_until))` for every booking in a blocking state | The database, not the app, guarantees no overlap, including under concurrent requests. Tested with 8 simultaneous inserts: exactly one wins. |
| A **request waiting for the owner is a booking in `pending_approval` with `hold_expires_at`** = the answer-by time (no separate holds table; the old unpaid `payment_pending` hold is gone with payments) | One constraint covers requests and confirmed bookings. Lapsed requests are flipped to `expired` lazily inside the booking transaction and when bookings are read. |
| `blocked_until = ends_at + buffer` maintained by trigger | `timestamptz + interval` is not immutable, so it can't be an index expression. |
| Explicit **state machine table** (`booking_transitions`) enforced by trigger, with every change logged to `booking_events` | Invalid transitions fail at the DB; the admin can inspect the whole lifecycle. |
| Public listing data in `properties` (with `approx_location` snapped to a ~160 m grid); exact address, coordinates and entry instructions in `property_private` | Row Level Security is per row, so sensitive columns live in a separate table readable only by the host, admins, and drivers holding a confirmed booking. |
| Clients can **read** bookings for their own rows but never **write** them | All booking and cash state changes go through server routes in transactions. |
| Admin role only grantable by the service role / SQL editor | Never selectable at signup; signup metadata is ignored for roles (tested). |
| Money in integer paise; times as `timestamptz`, displayed in Asia/Kolkata | No float rounding; no timezone drift. |
| Next.js 16 `cacheComponents` off | Nearly every page is per-user; classic dynamic rendering is simpler and avoids accidental caching of private data. |
| In-memory rate limiter for now | Good enough for one region on the pilot; swap to Upstash Redis in Phase 8. |

### Booking engine (Phase 4 detail)

1. `POST /api/bookings/quote` validates the window against weekly schedules, exceptions, min notice, advance limit, min/max duration, and vehicle fit; returns a price breakdown.
2. `POST /api/driver/bookings` runs one SQL function in a transaction: expire stale requests for the property, claim the time (`booking_hold_create`, the rush line's race-safe claim) and confirm it at once on an instant-book space, or leave it `pending_approval` until the owner answers. A `23P01` exclusion violation means "just taken": 409.
3. Nothing is paid in the app (since 2026-12-15): the driver pays the owner the price in cash on arrival. No platform fee, GST or commission (`platform_config.commission_bps` = 0).
4. At check-in the owner gets "Driver arrived: collect ₹X cash" and marks it received (the driver sees it) or not received (a dispute for admin). Details: [cash-payments.md](cash-payments.md).

Until 2026-12-15 steps 3 and 4 were Razorpay orders, verify, webhook, refunds and host earnings at 15% commission; those functions are dropped and their tables kept as history.

## 2. Data model (migrations in `backend/supabase/migrations`)

- **Identity**: `profiles`, `user_roles`, `hosts`, `vehicles`, `consent_records`, `platform_config`, `audit_logs`
- **Marketplace**: `properties`, `property_private`, `parking_spaces`, `parking_images`, `property_facilities`, `property_pricing`, `availability_schedules`, `availability_exceptions`, `verification_requests`, `saved_properties`
- **Bookings and money**: `bookings` (holds included), `booking_transitions`, `booking_events`, `booking_extensions`, `parking_sessions`, `access_credentials` (hashed OTP/QR, single use); `bookings.cash_status` for cash on arrival; `payments`, `payment_webhook_events`, `refunds`, `host_earnings`, `payouts` kept as history only
- **Trust and ops**: `reviews` (only after `completed`, one per side), `review_reports`, `notifications` (dedupe key), `notification_preferences`, `device_subscriptions`, `notification_jobs` (outbox with retries), `support_tickets`, `support_messages`, `disputes`, `incident_reports`, `ai_usage`, `search_events`
- **Storage buckets**: `listing-photos` (public), `avatars` (public), `verification` (private), `arrival-photos` (private). Paths start with the owner's user id.

## 3. Phases and status

Legend: ✅ done · 🔜 next · ⏳ later

### Phase 1: Foundation ✅
- Next.js 16 app, Tailwind 4 design tokens in a riso-poster style in navy and emerald (see THIRD_PARTY_NOTICES.md), light/dark/system theme saved to the profile
- Full database schema, RLS on every table, storage policies, exclusion constraint, state machine
- Auth: email+password with verification, Google sign-in (flag), phone OTP (flag), forgot/reset password, PKCE callback, token-hash confirm, POST-only sign-out, safe `next` redirects
- Onboarding with terms consent records, phone, first vehicle
- Roles: driver by default, self-service host via `become_host()`, admin only via SQL
- Driver/Host mode switch with mode-specific mobile bottom nav and desktop nav
- Vehicles CRUD, settings (appearance, account, password, connected providers, notification prefs, browser permission states with honest instructions, privacy visibility, data export, account deletion/anonymisation, host preferences)
- Landing page (no fabricated stats or testimonials), legal drafts, help page, host intro, host dashboard and admin overview with live counts
- Tests: 14 database tests (RLS, roles, verification gating, address privacy, overlap, buffers, concurrency, hold expiry, transitions, reviews) and 5 unit tests

### Phase 2: Host marketplace ✅
- 9-step listing wizard at `/host/listings/[id]?step=N`: location (Google Maps pin + entrance pin when `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` is set; otherwise "use my location" or a pasted Google Maps link), spaces and sizes with fit warnings, photos (resized and EXIF-stripped in the browser, then uploaded to `listing-photos/<user>/<listing>/`), facilities, weekly hours with presets and overnight/24h windows, pricing with live take-home, access and cancellation policy, declarations, preview and submit
- Listing assistant (`POST /api/host/listings/[id]/assist`): Gemini `generateContent` with JSON schema output and up to 4 photos (model from `GEMINI_MODEL`, default `gemini-3.8-flash`). Without a key, or on any error, it falls back to rule-based suggestions and says so. Max 20 uses per host per day, logged to `ai_usage`. Suggestions are editable and never certify sizes, safety or ownership
- 2026-12-15: the wizard, `/api/host/*` and the older host pages were replaced by the host workspace at `/host` (the former owner app, now inside this app): an 8-step listing form with a MapLibre pin on `/api/owner/*`, with the listing assistant at `POST /api/owner/parking/assistant`. Old `/host/listings`, `/host/calendar`, `/host/earnings` and `/host/start` addresses redirect there.
- Readiness, submission and review in SQL (migration `000007_listings.sql`): `listing_missing_items()`, `submit_listing()` (optional documents in the private `verification` bucket), `review_listing()` (admin only, audit log + host notification). Admin queue at `/admin/listings`
- Availability: `property_open_ranges()` returns bookable time as a multirange in Asia/Kolkata wall-clock time. Deferred constraint triggers refuse any schedule or exception change that removes time a live booking holds; archiving a listing or removing a space with upcoming bookings is also refused. Host calendar at `/host/calendar` (14 days, block off or open one-off time)
- Demo data: `backend/supabase/seed.sql` adds two demo hosts, one demo driver (no passwords) and 10 published listings marked `is_demo`, titled "Demo · …" and described as not real, across JP Nagar, Jayanagar, BTM Layout, Koramangala and HSR Layout. No photos
- Tests: 9 more database tests (readiness, submit, review, overnight and 24h hours, booking protection, archive guard) and 5 more unit tests
- Not yet tested against a hosted Supabase project, Google Maps or Gemini with real keys

### Phase 3: Driver marketplace ✅
- Search in SQL (migration `000009_search.sql`, safe to re-run): `search_parking()` finds published listings within a radius of the destination using the approximate location only, keeps spaces the vehicle fits (class, length, width, height, gate width + 20 cm), checks opening hours, notice, advance window, min/max stay and live bookings including buffers and unexpired holds, and applies price/covered/EV/CCTV/guard/instant filters. It logs each search to `search_events` with the destination rounded to about 1 km, and refuses points outside Bengaluru. `listing_availability()` says which spaces of one listing are free for a window
- `/explore`: destination search over an offline list of about 75 Bengaluru places (metro, hospitals, malls, offices, areas) plus "use my location"; when, vehicle, distance and filter controls; result cards with walk time, total price and free spaces; map with price pins (OpenStreetMap via Leaflet, so no key needed); list/map toggle on phones; the URL keeps the search so it can be shared. The landing-page search box lands here
- `/spaces/[id]`: photos, spaces and sizes, facilities, an approximate-area circle (never the gate), hours in Bengaluru time, access method, cancellation policy from the published policy text, and a booking card with a live price quote, per-space availability and a fit check against the driver's vehicles that explains why a space doesn't fit. Booking itself arrives in Phase 4, so the button is disabled
- Price quotes (`shared/lib/pricing.ts`): 30-minute blocks, weekend rate, daily cap, weekly and monthly rates and long-stay discount, shared by search, details and later checkout
- Saved spaces: bookmark from search or details; `/saved` shows photos, price and listings that stopped taking bookings
- Walking route opens Google Maps directions from the parking area to the destination (a plain link, no key)
- Tests: 7 database tests (distance, drafts and vacation, fit, hours/bookings/buffers, filters and search logging, area guard, per-space availability) and 11 unit tests (pricing, places, fit)
- Map tiles come from the public OpenStreetMap servers, which are fine for testing but not for real traffic under their tile usage policy. Swap to Google Maps (or a paid OSM tile host) and Google Places when keys arrive (Phase 8 checklist)

### Driver app rewrite (2026-12-09) ✅ mock mode
- Rebuilt the driver side from the "ParkFee Driver Application" spec and wireframe: home → results (filters, sort, list/map) → details (no exact address) → availability timeline (tap a range, live price) → checkout → mock payment → confirmation (address, entrance photo, OTP/QR, directions) → check-in → active session (server-clock countdown, extend with availability check) → check-out (overstay, final amount, ratings) → receipt; My bookings tabs, vehicles, saved, notifications, profile, settings (light/dark), help; login, register, forgot/reset password, onboarding. Installable PWA
- Code: `frontend/driver` (pure helpers, services with mock and shared adapters picked by `NEXT_PUBLIC_APP_MODE`, hooks), `shared/driver` (types, config, time and labels, used by the server too), `frontend/components/driver` (UI kit, shell, screens), routes in `frontend/app/(driver)` and `frontend/app/(account)`. `/spaces/:id` redirects to `/parking/:id`, `/signup` to `/register`. The landing page keeps the poster style; the driver screens use the spec look (off-white, charcoal, emerald)
- Contract for the shared backend: [driver-api-contract.md](driver-api-contract.md). The mock adapters implement it in the browser; mock payments are labelled as simulated everywhere
- Mock pricing is the spec's simple model (30-minute blocks, 10% platform fee min ₹5, 18% GST on the fee). In shared mode the backend's quote is the price shown and charged, so `shared/lib/pricing.ts` rules (weekend rate, caps) apply there
- Tests: 26 unit tests for pricing, slots, search, booking rules, clock and the full mock lifecycle; 6 component tests (timeline, sign in, register); Playwright flow on a phone and a desktop viewport (`npm run test:e2e`)

### Driver app follow-up (2026-12-09) ✅ mock mode
- Results list every space near the chosen place (free first) with approximate latitude/longitude and bay count. Details add "The site": Google photorealistic 3D map (`Map3DElement`) when a Maps key is set, otherwise a labelled to-scale site sketch with a tilt toggle, plus a bay table with dimensions
- New booking-details step (`/parking/[id]/book`): vehicle registration and type, fit check against the bay and gate, driving licence + ID (format checks incl. Aadhaar Verhoeff; only the ID's last 4 kept, as the owner decided), owner's terms to accept (versioned)
- Availability gets a Google Calendar–style day view (default) next to the timeline, "free / not booked yet" and booked notices, browser alerts when enabled, and "Add to Google Calendar" / .ics after booking
- No-show: not checked in 10 minutes after start → `no_show`, nothing owed, slot released to the waiting queue; first driver waiting gets 5 minutes to accept. Queue on the Upcoming tab, with a mock-only "simulate no-show" button
- Contract additions in [driver-api-contract.md](driver-api-contract.md) (identity, waitlist, terms_version, check_in_deadline)

### Rush hour: line, holds and live slots (2026-12-10) ✅ mock mode, SQL ready
- When a space is in demand, drivers wait in a virtual line per listing and day, like a ticketing site's waiting room: live place in line, ETA, and their turn starts on its own. A few choose at a time (10 by default, `platform_config.rush_capacity`), each with a 3-minute turn; a driver who closes the page drops out after 45 seconds
- With cash on arrival (2026-12-15) there is no payment window: confirming at checkout claims the time and books it in one step (the driver's turn in the line goes with them to checkout). Other drivers see the time as **Booked** on the timeline and the day calendar within a second; **On hold** (amber) only shows for the moment a claim is being made. A selection someone else just took is cleared with a note, and confirming it anyway is refused
- No double bookings is still decided by Postgres (`bookings_no_overlap`); the line only spreads load. Migration `000011_booking_rush.sql` adds `booking_queue_tickets`, `rush_enter/ticket/leave/slot_states` (authenticated) and `booking_hold_create/release` (service role: tries each space, catches `23P01`, needs the caller's turn when a line exists)
- Mock mode runs the same rules in an in-process engine (`backend/lib/rush`) behind `/api/rush/*`, shared between browsers on one server, with Server-Sent Events for live updates. The simulated-driver demo page and HTTP flood script from PR 7 were left out of main (2026-12-11); the simulator lives on as a test helper
- Tests: engine and load tests (2,000 random holds, 500 drivers on one slot, a 1,000-driver simulation), 9 Postgres concurrency tests (60 and 100 simultaneous inserts, 40 simultaneous joins), and a 3-browser Playwright test
- Limits: the mock engine lives in one server process (fine for `next dev`/`next start`, not serverless); the mock browser id is self-declared; waitlist offers skip the line (they are already first in their own queue)

### Phase 4: Booking and payments 🔜 (payments done 2026-12-10)
- ~~Razorpay payments~~ (removed 2026-12-15 for cash on arrival): server-side orders for the stored total, Checkout signature + Razorpay record check, idempotent capture shared by verify and the webhook (de-duplicated by event id), late-payment and duplicate-payment refunds, failed attempts, paid extensions (exclusion constraint re-checked), host earnings at 15% commission, driver cancellation with the policy refund sent to Razorpay, refund retry cron. SQL in `000010_payments.sql` (service-role only, safe to re-run)
- ~~Demo app Razorpay test mode~~ (removed 2026-12-15)
- ✅ Driver booking endpoints (2026-12-11): quote, create (instant-book holds through the rush line, request-to-book for the owner, idempotent), list, active, check-in, check-out with overstay, extension offers charged by the payment flow, reviews, issue reports, messages. SQL in `000013_driver_bookings.sql`, logic in `backend/lib/bookings`
- ✅ Owner answers requests (2026-12-14; pay-first part removed 2026-12-15): request-to-book drivers paid up front (now nothing is paid); the owner accepts (confirmed) or declines within 15 minutes (never past the start), and a decline or no answer frees the time. Owner API under `/api/owner/*` (bookings, accept/decline, cash ledger), live status on the driver's booking page, host requests card on `/host`. SQL in `000016_owner_answer_payouts.sql`
- ✅ Owner workspace on the shared backend (2026-12-15, [owner-workspace.md](owner-workspace.md)): workspace, profile and settings, spaces and availability (same tables as Host mode), listing assistant, check-in with the driver's code or QR, departure, owner cancel, notifications. SQL in `000017_owner_workspace.sql`
- ✅ Cash on arrival (2026-12-15, [cash-payments.md](cash-payments.md)), replacing online payments: no gateway, fees, commission, refunds, payouts or cashback. Booking needs no payment (instant spaces confirm at once, requests wait for the owner); at check-in the owner gets "Driver arrived: collect ₹X cash" and marks it received or not received (a dispute for admin). Razorpay, the payment cron, rewards and payouts are removed; their tables stay as history. SQL in `000018_cash_on_arrival.sql`
- ⏳ Still to do: no-show cron, driver identity on the server, a way for ParkFee to earn (online payments again, or invoicing owners) if wanted
- Tests: 18 SQL tests, 9 flow tests against the database (incl. the webhook route), 13 client/signature tests, 5 demo-app payment tests

### Phase 5: Physical operations ⏳
OTP check-in (hashed, expiring, attempt-limited), signed single-use QR, self check-in with optional location and photo, check-out, extensions (re-checked against the exclusion constraint), overstay detection, incident reports, offline fallback (cached confirmation + OTP shown offline).

### Phase 6: Platform management ⏳
Notification outbox (email via Resend, web push), reminders, ratings, admin tools, support tickets, disputes.
- ✅ Admin space at `/admin` (third role): overview, listing approval, disputes (refunds and payouts removed 2026-12-15; now a cash page and hosts' "cash not received" reports), user suspend and lift, read-only live view of requests, parked, arrivals and booking lines. Mock mode uses labelled demo data in the browser store; shared mode calls `/api/admin/*` and the `admin_*` functions in `000012_admin.sql` (each checks `is_admin()` and writes `audit_logs`). Suspending pauses a host's live listings (lifting restores exactly those), blocks new bookings and bans the Supabase sign-in
- ~~Earnings ledger and payout records~~ (2026-12-14, removed 2026-12-15: owners keep all the cash, Host mode's Earnings page is a cash ledger): one 15% commission everywhere (`shared/lib/commission.ts`, checked everywhere by a test), earnings ready 24 h after the stay, payout requests as records that ParkFee pays by bank transfer and marks with `payout_mark()`; Host mode's Earnings and Payouts pages show them
- ⏳ Still to do: admin role management in the UI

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
| Razorpay (not used since 2026-12-15) | Payments, if online payments come back | Test mode is free and immediate; live mode needs KYC/business verification. Route (marketplace settlements) needs separate activation |
| Gemini API | AI features | Free tier with rate limits; paid beyond that |
| Resend | Transactional email | Free tier; needs a verified sending domain |
| Web Push (VAPID) | Push notifications | Free; iOS needs the app installed to the home screen |
| SMS provider via Supabase (Twilio/MessageBird/etc.) | Phone OTP | Paid per SMS; Indian SMS needs DLT registration |
| Vercel | Hosting + cron | Hobby plan is non-commercial; Pro for a commercial launch |

Check each provider's current pricing before launch; these terms change.

## 5. Production launch prerequisites (not code)
Legal review of all policy drafts (including the cash-on-arrival terms), insurance arrangement, confirmation of residential-parking rules for pilot societies, DPDP Act privacy review, support staffing for the disputes queue.
