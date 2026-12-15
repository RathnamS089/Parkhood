# Owner API (/api/owner)

**Status: built.** Host mode of the ParkFee app (`/host`, the host workspace) reads and writes everything through these routes in shared mode. Setup, how the listing form maps onto the listing tables, check-in codes and limits: [owner-workspace.md](./owner-workspace.md). Requests, cash on arrival and the cash ledger: [cash-payments.md](./cash-payments.md). Sign-in is the app's own (email and password, or Google through Firebase; [authentication.md](./authentication.md)): the host is whoever is signed in, and Host mode is a mode of that account.

How it differs from the first proposal: check-in codes are derived from `ACCESS_TOKEN_SECRET` instead of stored `access_credentials` rows (a booking can only be checked in once, so a code can't be reused); extension actions answer 409 because drivers extend on their own when the time is free (and pay the extra in cash); photos go to the public `listing-photos` bucket under `<owner id>/`; push subscriptions are stored but nothing sends pushes yet.

The client (`frontend/host/services.ts`) calls `${NEXT_PUBLIC_API_BASE_URL}/owner` on the same origin with the session cookie. A Supabase access token as `Authorization: Bearer` also works for clients without a browser origin (scripts, tests); there is no CORS, so other sites can't call these routes. Responses are bare JSON unless the operation has no body; errors carry a user-facing `message` and a status such as 400, 401, 403, 404 or 409.

The backend derives the user from the session and checks the `hosts` row and the `host` role in `user_roles` on every call, never anything sent by the browser. `GET /session` says who is signed in and whether they host; `POST /session` turns on hosting (the "Start hosting" step of `/host`, which also records the Host Agreement consent). Only the signed-in owner's records come back, with driver contact details minimised for the booking state.

The wire format is the TypeScript types in [shared/owner/domain.ts](../shared/owner/domain.ts) (and [shared/owner/types.ts](../shared/owner/types.ts)): UUIDs, integer paise, ISO 8601 timestamps, and separate booking and cash statuses. Weekly schedules use local IST weekdays and HH:mm times, with `overnight` marking a closing time on the next day. Date-bounded booking checks use half-open intervals.

| Method and route | Body and response |
| --- | --- |
| GET `/session` | Return `{ user, roles, host, verification, suspended }` for the signed-in account. |
| POST `/session` | Turn on hosting for the signed-in account (host role, `hosts` row, Host Agreement consent). Return the GET body. |
| GET `/workspace` | Return `Workspace` containing the signed-in owner, that owner's listings and bookings, the cash ledger and notifications. Provision an empty profile on first owner sign-in if necessary. |
| PATCH `/profile` | Accept `{ name, phone, bio, property, permission, submit }`. Return `Owner`. Submission sets verification to pending until reviewed and must preserve status fields controlled by the server. |
| PATCH `/settings` | Accept and return `Preferences`. |
| POST `/support` | Accept `{ message, bookingId? }`. Verify ownership of an attached booking. |
| POST `/parking` | Accept `{ input: ListingInput, intent }` and return `Listing`. Intent is `draft` or `submit`. |
| PATCH `/parking/:id` | Accept `{ input: ListingInput, intent }` and return `Listing`. Intent is `draft`, `submit` or `edit`. Validate storage paths and preserve existing reservations. |
| POST `/parking/:id/status` | Accept `{ status }` with `live`, `paused` or `archived`. Return `Listing`. Going live requires current approval. Reject archiving when confirmed or active reservations exist. |
| PUT `/parking/:id/availability` | Accept `Availability` and return `Listing`. Apply recurring rules, notice, buffer and vacation mode to new reservations. Reject blocks or capacity changes that conflict with confirmed reservations. |
| POST `/parking/assistant` | Accept `{ photos: [{ category, storagePath }] }`. Return `{ title, description, facilities, obstacles, missingPhotos }`. All three lists contain strings. Authorize every image read, use Gemini credentials server-side, and treat all suggestions as unverified. |
| POST `/bookings/:id/actions` | Accept `{ action, credential?, reason?, details? }` and return `Booking`. For `check_in`, require exactly one credential variant described below. |
| GET `/transactions` | Return the owner's cash ledger (`Entry[]`): one line per booking where the driver arrived, `due`, `received` or `not_received`. |
| POST `/notifications/read` | Accept `{ id? }`. Omit the ID to mark the owner's notifications as read. |
| GET `/notifications/push-key` | Return `{ publicKey }` containing the VAPID public key. |
| POST `/notifications/subscriptions` | Accept the browser's push subscription JSON. Store it against the authenticated owner and device. |
| DELETE `/notifications/subscriptions` | Accept `{ endpoint }` and remove the matching owner/device subscription. |

## Schema integration

| Owner workspace view | Existing sources and integration work |
| --- | --- |
| Owner account | `profiles`, `hosts`, `user_roles` and the host onboarding routes. |
| Listings and availability | `properties`, `parking_spaces`, `parking_images` and the listing tables. Map availability, review and pause transitions there. |
| Bookings and cash | `bookings` (`cash_status`, `cash_received_at`, `cash_reported_at`) and `parking_sessions` (overstay). `booking_cash_json` gives the amount: price plus approved extensions plus overstay. No fees and no commission. |
| Notifications | `notifications` and `notification_preferences`. Host mode subscribes to `notifications` (filtered by `user_id`, RLS applies; migration 000017 adds it to the `supabase_realtime` publication). |

## Listings and bookings

Photos go to the shared `listing-photos` bucket (public, like Host mode's photos; its policy lets an owner write only under their own folder). The browser compresses and uploads images to `{ownerId}/{photoId}.webp` or PNG when browser WebP encoding is unavailable, and `/parking` saves the paths. Storage policies may grant owner-scoped write and read permissions to that prefix. Persist storage paths. Generate signed URLs for authorised viewers and expose photos to the driver marketplace only through approved eligible listings. Keep exact entry instructions restricted to authorised parties.

Owner booking responses contain only `vehicle.plate_masked` (for example, `KA •••• 4821`), or `null`. Derive it server-side with the Parkhood plate masking rule. Exclude raw plate fields, raw vehicle snapshots and full registration numbers in notification text and push payloads.

Supported booking states are `pending_approval`, `confirmed`, `active`, `completed`, `cancelled`, `expired`, `no_show`, and `disputed`. The independent `cash` field is `{ amountPaise, status, receivedAt, reportedAt }` with status `due`, `received`, `not_received` or `none`. Validate each action transactionally with current state, ownership, vehicle bay and conflicts.

- Approve a pending request into `confirmed` (cash due on arrival).
- Reject a pending request into `cancelled`. Release its time; nothing was paid.
- Check-in requires a confirmed booking. Allow it from 30 minutes before `starts_at`, inclusive, to the earlier of `ends_at` and 10 minutes after `starts_at`, exclusive. At the driver's deadline, an unclaimed confirmed booking becomes `no_show` (nothing owed) and the bay is released through the shared booking workflow.
- For OTP submit `credential: { method: "otp", otp }`. For QR submit `credential: { method: "qr", qr_payload }`, forwarding the exact string from the driver's `BookingAccess.qr_payload`. The proposed shared format is `parkfee:check-in:v1:<compact signed token>`. Keep the payload opaque to the driver app and coordinate the issuer and verifier together. Bind the signed token to the booking, its validity window and a single-use nonce. Verify server-side, enforce the configured access method, limit attempts and atomically consume the matching `access_credentials` row when the `parking_sessions` entry and booking status are updated. Return `active` only on success. The owner is then told to collect the cash ("Driver arrived: collect ₹X cash").
- The mock adapter accepts the existing `parkfee:mock:<booking UUID>` format for the same booking, plus the existing `parkfee:demo:PF-DEMO<n>` fixture format when the selected fixture has that exact reference. Production must reject demo credentials.
- `cash_received`: the owner has the driver's cash (from `due`, or from `not_received` if it turned up later, which resolves the dispute). The driver sees it on their booking.
- `cash_not_received` (optional `reason`): only from `due`, once. Opens a `cash_not_received` dispute for ParkFee support and tells the driver.
- Confirm departure for an active booking; any overstay is added to the cash.
- Extensions: drivers extend on their own when the time is free; the owner is told to collect the extra.
- Cancel an eligible pending or confirmed booking and store the reason. Nothing is refunded (nothing was paid). Publish the changed status to the driver experience.

## Cash and notifications

Drivers pay the owner in cash on arrival, so there are no settlements: no
commission, no payout requests and no payout account. The ledger is what the
owner collected, what's still to collect and what they reported as not
received ([cash-payments.md](./cash-payments.md)). A request-to-book booking
carries `answerBy`; declining or not answering frees the time.

Publish changes from the existing Supabase Realtime `public.notifications` table, scoped by the recipient and protected by row-level security. Web push accepts a JSON payload with `title`, `body` and an optional relative `href` (a `/host/...` path); the app's service worker (`frontend/public/sw.js`) shows it. Booking events, arrivals ("collect the cash") and verification updates originate in the shared backend.
