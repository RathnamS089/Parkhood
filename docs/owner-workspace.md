# The owner app on the shared backend

What the owner app (`apps/parkfee-owner`) calls once someone has signed in
(email or Google through Firebase, see [authentication.md](authentication.md)),
and how it maps onto the tables the driver app already uses. One account, one
set of spaces: a space added in the owner app shows up in Host mode of the
ParkFee app and the other way round.

## Set up

1. **Run migration `20261215000017_owner_workspace.sql`** in the Supabase SQL
   editor (after `000016`). It's re-runnable. Or paste the whole of
   `backend/supabase/setup/dev-reset-and-setup.sql` on a project with no real
   data.
2. **Set `ACCESS_TOKEN_SECRET`** in `frontend/.env.local` (and on Vercel):
   `openssl rand -hex 32`. Without it drivers keep checking themselves in and
   the owner app's check-in answers "Check-in codes aren't set up".
3. Owner app `.env.local`: `NEXT_PUBLIC_APP_MODE=shared`,
   `NEXT_PUBLIC_API_BASE_URL=http://localhost:3000/api` (later the deployed
   driver app), the Supabase URL and anon key, and the Firebase settings for
   Google. The driver app needs `SUPABASE_SERVICE_ROLE_KEY` and, for a
   deployed owner app, `OWNER_APP_ORIGINS`.
4. Optional: `GEMINI_API_KEY` for the listing assistant (without it the
   assistant answers from simple rules), `VAPID_PUBLIC_KEY` and
   `VAPID_PRIVATE_KEY` to let owners turn on web push.

## Endpoints

Under `/api/owner`, bare JSON in the owner app's own shapes
(`apps/parkfee-owner/lib/owner/domain.ts`, mirrored in `shared/owner/types.ts`),
errors as `{ message }`. Every call needs a Supabase access token
(`Authorization: Bearer`, from an allowed origin) or this app's session cookie,
and a `hosts` row.

| Route | What |
|---|---|
| `GET /workspace` | Owner, spaces, bookings, ledger entries, notifications and payout summary in one call. Expires lapsed requests first. |
| `PATCH /profile` | Name, phone, bio, property note, permission; `submit: true` finishes onboarding. |
| `PATCH /settings` | Theme, default hourly price and weekly hours for new spaces, automatic approval, vacation mode, email and push choices. |
| `POST /support` | A support ticket, optionally about one of the owner's bookings. |
| `POST /parking`, `PATCH /parking/:id` | Save a space from the form. `intent`: `draft`, `submit` (also sends it for review, after `listing_missing_items`), `edit`. |
| `POST /parking/:id/status` | `live` (approved spaces only), `paused`, `archived` (not with upcoming bookings). |
| `PUT /parking/:id/availability` | Weekly hours, blocked time, gap between bookings, notice. |
| `POST /parking/assistant` | Title, description, visible facilities, obstacles and missing photos from the uploaded photos. 20 a day. |
| `POST /bookings/:id/actions` | `approve`, `reject`, `check_in` (with the driver's code or QR), `depart`, `cancel`. Extensions answer 409: drivers extend by paying. |
| `GET /bookings`, `GET /transactions`, `GET /payouts`, `POST /payouts/requests` | As before ([owner-answer-and-payouts.md](owner-answer-and-payouts.md)). |
| `POST /notifications/read` | One (`{ id }`) or all. |
| `GET /notifications/push-key`, `POST`/`DELETE /notifications/subscriptions` | Web push subscriptions (stored in `device_subscriptions`). |

Spaces, profile, settings and notifications go through a Supabase client acting
as the owner, so RLS and the listing guards apply: owners only touch their own
rows, can't verify a space, and can't take away time or bays a driver booked
(the database refuses with a sentence the owner app shows). Bookings and money
use the service role, scoped to the owner.

## How the form maps

| Owner app | Database |
|---|---|
| title, description, area | `properties.title`, `description`, `locality` |
| address + map pin | `property_private.address_line`, `location` (the address is saved once there's a pin) |
| entrance location | `property_private.landmark` |
| property type | `properties.property_type` (Gated community = villa) |
| bays, size in metres | one `parking_spaces` row per bay, in cm; fewer bays switches the extra ones off |
| vehicle types | `supported_classes` (Motorcycle = two_wheeler, SUV = suv + muv, EV alone = hatchback + sedan) |
| facilities | `property_facilities` (Covered parking = weather_protection and covered bays) |
| photos | `parking_images`, files in the public `listing-photos` bucket under `<owner id>/` |
| prices, booking length | `property_pricing` |
| weekly hours | `availability_schedules` via `set_weekly_schedule` (Mon-first days to Sunday = 0; overnight days end the next morning; a 24-hour day is two windows) |
| blocked periods | `availability_exceptions` (kind `blocked`; open time added in Host mode stays) |
| gap, notice | `properties.buffer_minutes`, `min_notice_minutes` |
| vacation | `hosts.vacation_mode`: it hides **all** the owner's spaces from search |
| self service / owner assisted | `access_method` open_access / host_assisted (a security-assisted space stays so) |
| entry and gate instructions | `property_private.entry_instructions`, `gate_code_hint` (200 characters) |
| automatic approval | `properties.instant_book` |
| permission | the three declarations |

`properties.owner_form` keeps the form's own words for vehicle types,
facilities and weekly hours, and is only used while it matches the columns:
an edit in Host mode wins. Status: draft and rejected show as Draft (rejected
with verification "rejected" and the reason), pending verification as In
review, published as Live.

Saving isn't one transaction: if the database refuses part way (say, a block
over a booking), the earlier parts stay saved and the message says what to fix.

## Check-in codes

A confirmed booking on a host-assisted space shows the driver a 6-digit code,
and on a security-assisted space a QR code
(`parkfee:check-in:v1:<HS256 token>` with the booking id and its end time).
Both come from `ACCESS_TOKEN_SECRET` and the booking id
(`backend/lib/bookings/access-codes.ts`), so nothing is stored. The owner types
the code or scans the QR in the owner app; the server checks it belongs to
that booking, then `owner_booking_check_in` applies the same window as the
driver's own check-in (30 minutes before the start to 10 minutes after). Five
wrong codes lock a booking for 15 minutes (per server instance). A booking can
only be checked in once, so a code can't be used twice. The driver can still
tap "Gate opened · Check in" themselves.

## Owner cancels

`booking_cancel_by_host`: a confirmed booking that hasn't ended is cancelled,
the driver gets back everything they paid (fees included, sent to Razorpay
straight away, or by `/api/cron/payments` if Razorpay can't be reached), the
owner's earning is reversed, and the driver is told. A request the owner
hasn't answered is declined. A booking the driver is paying for right now
can't be cancelled.

## Limits

- Web push subscriptions are stored, but nothing sends pushes yet (no sender
  for `device_subscriptions`). In-app notifications update live through
  Supabase Realtime on `notifications`.
- Owner profiles have no admin review screen: the profile shows "in review"
  once sent, and ParkFee approves each space (that's what lets it go live).
- Overstay charges are recorded at check-out but not collected (as for the
  driver's own check-out).

## Tests

- `backend/tests/db/owner-workspace.test.ts`: check-in with the code, the
  window, departure, owner cancel with a full refund, permissions, and the
  weekly hours the owner app writes, on a real Postgres.
- `backend/tests/unit/owner/listing-map.test.ts`, `access-codes.test.ts`,
  `workspace.test.ts`: form mapping both ways, the database limits as
  messages, codes and QR signatures, notifications and profile.
