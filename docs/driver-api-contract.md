# Driver app API contract

What the driver app expects from the shared ParkFee backend when
`NEXT_PUBLIC_APP_MODE=shared`. The mock adapters in `frontend/driver/services/mock`
implement exactly this behaviour in the browser, and `frontend/tests/unit/driver/services.test.ts`
is the executable version of the rules below. TypeScript shapes live in
`shared/driver/types.ts`; the backend should return those field names.

The driver app does not own booking data. It never writes bookings, payments or
availability anywhere except through these endpoints.

## Conventions

| Topic | Rule |
|---|---|
| Base URL | `NEXT_PUBLIC_API_BASE_URL` (default `/api`, this Next.js app) |
| Auth | Supabase session. Every request sends `Authorization: Bearer <access_token>`. The backend derives the user and role from the token. The app never sends a role and never treats one it receives as authorisation. |
| Role | Driver endpoints require the `driver` role server-side; a host using driver mode also has it. |
| IDs | UUID v4 strings |
| Money | integer paise (`₹75.47` is `7547`), currency `INR` |
| Time | ISO 8601 with offset or `Z`. The app shows Asia/Kolkata. Dates (`YYYY-MM-DD`) are IST calendar days. |
| Slots | 30-minute steps. Start and end must be on a step. |
| Success envelope | `{ "data": <payload>, "server_now": "<ISO>" }`. `server_now` is used to correct the phone's clock for countdowns, so send it on every response. |
| Error envelope | HTTP 4xx/5xx with `{ "error": { "message": "<shown to the user>", "code": "<optional>", "details": <optional> } }` |
| Status codes | 401 unauthenticated, 403 forbidden, 404 not found, 409 conflict (slot taken, wrong state, hold expired), 422 validation |
| Idempotency | `POST /driver/bookings` sends `Idempotency-Key`. A retry with the same key and user returns the original booking instead of creating another. |

## Booking status

The app uses exactly these values. Payment status is a separate field.

| `status` | Meaning | Database `booking_status` values that map to it |
|---|---|---|
| `pending_approval` | Request-to-book space, paid; the owner must accept by `hold_expires_at` or the driver is refunded in full | `pending_approval` |
| `payment_pending` | Held for 10 minutes (`hold_expires_at`) until paid | `payment_pending` |
| `confirmed` | Paid; address and access details revealed | `confirmed` |
| `active` | Checked in and parked | `checked_in`, `active`, `extension_requested`, `overstayed` |
| `completed` | Checked out | `completed` |
| `cancelled` | Cancelled by driver or owner | `cancelled` |
| `expired` | Hold ran out or owner didn't answer | `expired` |
| `no_show` | Driver never checked in | `no_show` |
| `disputed` | Issue under review | `disputed` |

DB `refund_pending` / `refunded` are payment facts: report them as `payment_status`
(`refund_pending`, `refunded`, `partially_refunded`) with the booking's own status
(`cancelled` usually). `payment_status` values: `not_started`, `pending`, `authorized`,
`captured`, `failed`, `refund_pending`, `partially_refunded`, `refunded`.

Vehicle type: the app's `other` is the database's `muv`.

## Privacy

`ParkingSummary` and `ParkingDetails` (search, details, saved) carry only the
neighbourhood (`approx_area`) and a location snapped to about 150 m. The exact
address, exact coordinates, entrance photo, entry instructions, OTP and QR
payload are returned only inside `Booking.access`, and only when the booking
belongs to the caller and is `confirmed`, `active`, `completed` or `disputed`.
Otherwise `access` is `null`.

## Booking rules added on 2026-12-09

- **Booking details step.** Before booking, the driver picks a vehicle (registration number and type), the app checks it fits the bay (length, width, roof/gate height, gate 20 cm wider than the car; same rule as `shared/lib/fit.ts`), the driver gives a driving licence number and an ID (type + number), and accepts the owner's terms. The backend must re-check the fit and that licence + ID are on file.
- **Identity data kept.** Full driving licence number, ID type, and only the **last 4 characters** of the ID number. The browser cuts the ID before sending; the backend must not accept or store more. No document photos. Owners see `licence_masked` (`KA01••••••••345`), the ID type and last 4.
- **Owner's terms.** `ParkingDetails.site.terms` with `terms_version`. `POST /driver/bookings` and `POST /driver/waitlist` send the `terms_version` the driver accepted; 409 if it isn't the current one.
- **No-show.** `Booking.check_in_deadline` = start + 10 minutes. A `confirmed` booking not checked in by then becomes `no_show`, with **no refund**, and its time is released to the waiting queue. Check-in is refused after the deadline.
- **Waiting queue.** A driver can queue for booked time. When time is released (cancellation, no-show, expired hold), the first driver waiting (by join time) whose whole window is now free gets an offer for **5 minutes** (`offer_expires_at`); accepting creates a normal 10-minute payment hold, even on request-to-book spaces. A lapsed offer becomes `expired` and passes to the next driver.
- **Search** returns every space near the destination, free ones first; spaces booked for the interval come back with `availability: "unavailable"` so drivers can open them and join the queue. `ParkingSummary.spaces_count` gives the number of bays.

## Endpoints

### Account

| Method and path | Body / query | Returns |
|---|---|---|
| `GET /me` | | `{ profile, roles }`. Profile has `id`, `email`, `full_name`, `phone`, `avatar_url`, `driver_onboarded_at`, `created_at`. |
| `PATCH /me` | `{ full_name?, phone? }` | `{ profile }` |
| `POST /onboarding` | `{ full_name, phone, accept_terms: true }` | `{ profile }` |

Sign in, sign up, Google OAuth, password reset and sign out go straight to Supabase Auth from the browser.

### Parking

| Method and path | Body / query | Returns |
|---|---|---|
| `GET /driver/parking/search` | `lat, lng, q, starts_at, ends_at, vehicle_type?, radius_m?` plus filters `max_hourly_paise?, max_distance_m?, covered?, cctv?, verified?, available_now?` and `sort` = `recommended`, `distance`, `price` or `rating` | `{ items: ParkingSummary[], total, server_now }`. Only spaces open and free for the whole interval, for that vehicle type. |
| `GET /driver/parking/:id` | | `ParkingDetails`: photos, owner (first name, verified, rating, response time), dimensions, entrance, facilities, house rules, cancellation policy, min/max stay, instant book, check-in method, recent reviews, and `site { spaces[] (label, length/width/height cm, covered, vehicle_types), layout, terms[], terms_version }`. No exact address. |
| `GET /driver/parking/:id/reviews` | | `Review[]` |
| `GET /driver/parking/:id/availability` | `date=YYYY-MM-DD` | `DayAvailability`: 48 slots for the IST day, each `available`, `unavailable` (closed, past, beyond the advance window), `booked` or `held` (another driver is paying for it right now; it comes back if their hold runs out). Live changes come from the rush stream below. |
| `GET /driver/parking/recommended` | `lat, lng` | `ParkingSummary[]` |
| `GET /driver/parking/nearby` | `lat, lng, limit` | `ParkingSummary[]` |
| `GET /public-parking` | `lat, lng, radius_m?` (default 1500, max 5000), `limit?` (default 20, max 50) | `{ lots: PublicLot[], source, attribution }`. Public lots from OpenStreetMap. They can't be booked and have no live occupancy. No sign-in needed. |
| `GET /driver/saved` · `GET /driver/saved/ids` | | `ParkingSummary[]` · `string[]` |
| `PUT /driver/saved/:id` · `DELETE /driver/saved/:id` | | `null` |

### Booking

| Method and path | Body | Returns and rules |
|---|---|---|
| `POST /driver/bookings/quote` | `{ parking_id, starts_at, ends_at }` | `Quote` with `source: "backend"`. Parking fee per started 30 minutes at the hourly rate; platform fee 10% of that, minimum ₹5; GST 18% on the platform fee only. 422 for min/max stay or off-step times. |
| `POST /driver/bookings` | `{ parking_id, vehicle_id, starts_at, ends_at, terms_version, rush_ticket_id? }` + `Idempotency-Key` | `Booking`. Checks the vehicle is the caller's and fits the space, the window is valid, and no overlap (409 otherwise, decided in the database, not in the app). Every booking starts `payment_pending` with `hold_expires_at` = now + 10 min. On request-to-book spaces it also has `needs_approval: true`: once paid it becomes `pending_approval` and waits for the owner (see `docs/owner-answer-and-payouts.md`). The total is fixed here and never taken from the browser. Instant-book holds go through `booking_hold_create()` (migration `000011`): 409 `taken` with `details.blocker` (`held` or `booked`) when someone got there first, 409 `queue` with `details.ticket` when the space has a line and it isn't the caller's turn yet, 409 `already_holding` for a second hold in the same line. |
| `GET /driver/bookings` | | `Booking[]`, newest start first. The app groups them into Upcoming, Active, Completed and Cancelled tabs. |
| `GET /driver/bookings/active` | | The caller's `active` booking, else the next `confirmed` one, else `null` |
| `GET /driver/bookings/:id` | | `Booking` (caller's only, 404 otherwise) |
| `POST /driver/bookings/:id/cancel` | `{ reason }` | `Booking` with `refund_paise`. Allowed for `pending_approval`, `payment_pending`, `confirmed` before the start. Withdrawing a paid `pending_approval` request refunds everything. Otherwise the refund follows the space's policy: full (including fees) before `full_refund_hours`; `late_refund_percent` of the parking fee after that until the start; nothing after. |
| `POST /driver/bookings/:id/check-in` | `{ method: "otp" \| "qr" \| "self", arrival_photo? }` | `Booking` with `status: "active"`, `checked_in_at`. Only `confirmed`, from 30 minutes before `starts_at` (inclusive) until the earlier of `ends_at` and `check_in_deadline` (exclusive), with the space's own method. |
| `POST /driver/bookings/:id/extension/check` | `{ new_ends_at }` | `{ ok, reason, quote, latest_possible_end }`. Only for `active`. Must stay within max stay, opening hours and free slots. |
| `POST /driver/bookings/:id/check-out` | | `CheckoutSummary`: `{ booking, actual_minutes, additional_charges, final_amount_paise }`. Overstay after a 10-minute grace is billed per started 30 minutes at 1.5× the hourly rate. |
| `POST /driver/bookings/:id/issues` | `{ booking_id, category, message }`, category one of `access`, `space_taken`, `safety`, `payment`, `damage`, `other` | `{ id }` |
| `POST /driver/bookings/:id/messages` | `{ message }` | `null` (relayed to the owner app) |
| `POST /driver/bookings/:id/review` | `{ booking_id, parking_rating 1–5, owner_rating 1–5, comment? }` | `Review`. Only `completed`, once. |

### Driver identity

| Method and path | Body | Returns and rules |
|---|---|---|
| `GET /driver/identity` | | `DriverDetails { licence_number, id_type, id_last4, updated_at }` or `null` |
| `PUT /driver/identity` | `{ licence_number, id_type, id_last4 }` | `DriverDetails`. `id_type` is `aadhaar`, `pan`, `passport` or `voter_id`. Licence format: state code + RTO (2) + year (4) + 7 digits. Never send or store the full ID number. |

### Waiting queue

| Method and path | Body | Returns and rules |
|---|---|---|
| `GET /driver/waitlist` | | `WaitlistEntry[]`: `status` `waiting`, `offered`, `accepted`, `expired` or `left`; `position` (1 = next); `offer_expires_at` while offered |
| `POST /driver/waitlist` | `{ parking_id, vehicle_id, starts_at, ends_at, terms_version }` | `WaitlistEntry`. 409 if the time is actually free (book it instead) or the terms changed. Same vehicle and identity checks as a booking. |
| `DELETE /driver/waitlist/:id` | | `null`. A live offer passes to the next driver. |
| `POST /driver/waitlist/:id/accept` | | `Booking` in `payment_pending` with a 10-minute hold. 409 when there is no live offer. |

### Rush hour: line, holds and live slots

When more drivers want a space for one day than can sensibly choose at once,
they wait in a virtual line, like a ticketing site's waiting room. The line is
per listing and IST day. A few drivers (`capacity`, default 10) choose at a
time; each gets a turn (`admit_ms`, default 3 minutes) to pick a time and start
checkout, then a normal payment hold. The next driver is let in as soon as
someone pays, releases, leaves or runs out of time. Drivers who close the page
drop out after 45 seconds without a heartbeat. In this app the routes are
served at `/api/rush/...` (both modes).

| Method and path | Body / query | Returns and rules |
|---|---|---|
| `POST /rush/enter` | `{ parking_id, date, client_id? }` | `TicketView`: `state` `waiting`, `admitted`, `holding`, `done`, `left` or `expired`; `position` (1 = next) while waiting; `waiting`, `shopping`, `capacity`, `eta_seconds`; `admit_ms_left` and `admit_window_ms` while it is the driver's turn. Idempotent: entering again returns the same place in line. `client_id` is the mock-mode browser id; shared mode uses the session. |
| `POST /rush/leave` | `{ ticket_id, client_id? }` | `null`. The next driver is let in. |
| `GET /rush/snapshot` | `parking_id, date, ticket_id?, client_id?` | `RushSnapshot { slots[48] free\|held\|booked, mine[] (slot indexes the caller holds), ticket, hold, version }`, merged by the app over `DayAvailability`. |
| `GET /rush/stream` | same as snapshot | Server-Sent Events, `event: snapshot` with the same payload whenever the line or the day changes (and a heartbeat that keeps the ticket alive). Clients fall back to polling the snapshot. |
| `GET /rush/holds/:id` · `POST /rush/holds/:id/confirm` · `POST /rush/holds/:id/release` | `{ client_id? }` | `HoldView { state held\|booked\|released\|expired, expires_at, ms_left }`. Mock mode only; in shared mode confirm is the payment verify route and release is cancel. |

Countdowns use `ms_left` / `admit_ms_left` from the server rather than the
phone's clock. Postgres guarantees no double booking with the
`bookings_no_overlap` exclusion constraint; the line only spreads the load and
makes the wait visible.

### Payments

Razorpay Standard Checkout. Setup, flows and the webhook: [payments.md](payments.md).

| Method and path | Body | Returns and rules |
|---|---|---|
| `GET /payments/config` | | `{ provider: "razorpay" \| "mock", mode: "test" \| "live" \| null, key_id, flow: "backend" \| "demo" \| null }`. Public key id only. The app labels test mode from this. |
| `POST /driver/payments/orders` | `{ booking_id, purpose: "booking" \| "extension", extension_ends_at? }` | `PaymentOrder { id, booking_id, amount_paise, currency, provider: "razorpay", key_id, purpose, test_mode, hold_expires_at }`. The server creates the Razorpay order for the stored total (or the stored `booking_extensions` row in `payment_pending`), and reuses an open order for the same amount. 409 if the hold expired or the booking doesn't need payment; 503 when Razorpay isn't configured. |
| `POST /driver/payments/verify` | `{ order_id, provider: "razorpay", razorpay_payment_id, razorpay_order_id, razorpay_signature }` | `{ result: PaymentResult, booking }`. Only the order's driver. Checks HMAC-SHA256(`order_id\|payment_id`) with the key secret, then Razorpay's own record (captures it if auto-capture is off). Only then does the booking become `confirmed` or the extension apply. Money that arrives after the hold ended is refunded in full and `result.status` is `failed`. |
| `POST /webhooks/razorpay` | Razorpay event, `X-Razorpay-Signature`, `x-razorpay-event-id` | Source of truth. Same capture as verify (idempotent), plus `payment.failed`, `refund.processed`, `refund.failed`. |

`Booking.payment` (optional) says how it was paid: `{ provider, payment_id, method, test_mode }`.
`Booking.payment_status` is `refund_pending` while a refund is on its way.
`Booking.cashback_used_paise` is ParkFee cash taken off the booking (Razorpay was charged the rest) and
`Booking.cashback_returned_paise` the part of a refund given back as ParkFee cash. `PaymentOrder.cashback_paise`
is the cash on that order. ParkFee cash runs in mock mode only for now; see [payments.md](payments.md#parkfee-cash-cashback-rewards).

`POST /driver/bookings/:id/cancel` refunds through Razorpay: the policy amount is
computed in the database (`refund_due_paise`, same rule as `frontend/driver/lib/rules.ts`),
the refund is opened in the same transaction as the cancellation, then sent to Razorpay
with our refund id as its receipt (unique per payment, so a retry can't refund twice).
`GET /cron/payments` (Bearer `CRON_SECRET`) re-sends refunds that couldn't reach Razorpay.

### Vehicles

| Method and path | Body | Returns |
|---|---|---|
| `GET /driver/vehicles` · `GET /driver/vehicles/:id` | | `Vehicle[]` (default first) · `Vehicle` |
| `POST /driver/vehicles` | `VehicleInput` | `Vehicle`. Plate normalised (`KA01AB1234`, BH series allowed), unique per driver. First vehicle becomes default. |
| `PATCH /driver/vehicles/:id` | partial `VehicleInput` (incl. `is_default: true`) | `Vehicle` |
| `DELETE /driver/vehicles/:id` | | `null`. 409 when an upcoming or active booking uses it. |

### Notifications

| Method and path | Body | Returns |
|---|---|---|
| `GET /driver/notifications` | | `Notification[]` |
| `GET /driver/notifications/unread-count` | | `{ count }` |
| `POST /driver/notifications/:id/read` · `POST /driver/notifications/read-all` | | `null` |
| `GET /driver/notification-preferences` · `PUT` | `NotificationPrefs` | `NotificationPrefs` |

## What is not implemented on the backend yet

The `/driver/...` routes above are the contract. In this repository the
existing `/api/*` routes cover profile, onboarding, vehicles, saved spaces and
search (Phases 1 to 3), payments (`/driver/payments/orders`,
`/driver/payments/verify`, the Razorpay webhook) and every
`/driver/bookings` route: quote, create, list, active, details, cancel,
check-in, check-out, extension check, review, issues and messages
(`backend/lib/bookings`, SQL in migration `000013_driver_bookings.sql`).

How the booking routes behave in shared mode:

- **Create.** Instant-book spaces go through `booking_hold_create()` (the rush
  line and its race-safe claim). Request-to-book spaces get a
  `payment_pending` booking with `needs_approval` claimed the same way (the
  `bookings_no_overlap` constraint decides any race). Once paid it waits for
  the owner (`pending_approval`, `hold_expires_at` = the answer-by time:
  `owner_answer_minutes` after payment, never after the start); a decline or
  no answer refunds it in full (migration `000016`,
  `docs/owner-answer-and-payouts.md`). The commission is
  added in the database from `platform_config`. The booking stores the
  `Idempotency-Key` and the accepted `terms_version`; the server computes the
  terms version from the listing's house rules and restrictions exactly like
  `GET /driver/parking/:id` does.
- **Cancel** hands an unpaid hold back with `booking_hold_release()`, so a
  driver who changes the time keeps their turn in the line.
- **Check-in.** OTP and QR credentials aren't issued yet (Phase 5), so shared
  bookings report `check_in_method: "self"` and the route checks the window
  only. `arrival_photo` is accepted but not stored.
- **Check-out** records overstay on the parking session and shows it in
  `additional_charges`; collecting that money is still to do.
- **Extension check** also offers the extension for payment (a
  `booking_extensions` row in `payment_pending` at the server's price), which
  `POST /driver/payments/orders` with `purpose: "extension"` then charges.
  The time isn't held meanwhile; `payment_capture()` re-checks it and refunds in
  full if someone booked it first.
- **Issues** become `disputes` rows (the admin space's queue); the owner gets a
  notification. **Messages** reach the owner as notifications.
- **Reviews** are `driver_to_host` reviews: `overall` is the space's stars and
  `ratings.communication` the owner's.

Still missing: driver identity on the server (`/driver/identity`; booking
creation can't check the licence and ID yet), the waiting queue
(`/driver/waitlist`), notifications routes, the owner's accept/decline for
requests, and a cron that expires unanswered requests and marks no-shows.
