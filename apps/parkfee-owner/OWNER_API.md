# ParkFee owner API contract

**Status: built.** Parkhood serves every route below under `/api/owner` (see [owner-workspace.md](../../docs/owner-workspace.md) for setup, how the form maps onto the listing tables, check-in codes and limits, and [owner-answer-and-payouts.md](../../docs/owner-answer-and-payouts.md) for requests, the ledger and payouts). They check the `hosts` row on the server, not `app_metadata.role`. Sign-in: `GET/POST /session` (who is signed in, and turning on hosting) and Google sign-in through Firebase at `POST ${NEXT_PUBLIC_API_BASE_URL}/auth/firebase` (see [authentication.md](../../docs/authentication.md)). Differences from the proposal below: check-in codes are derived from `ACCESS_TOKEN_SECRET` instead of stored `access_credentials` rows (a booking can only be checked in once, so a code can't be reused); extension actions answer 409 because drivers extend by paying; photos go to the public `listing-photos` bucket under `<owner id>/`; push subscriptions are stored but nothing sends pushes yet.

The owner adapter calls `${NEXT_PUBLIC_API_BASE_URL}/owner`. Return JSON unless the operation has no response body. Send error responses with a user-facing `message` and an appropriate status such as 400, 401, 403, 404 or 409. The request client sends the Supabase access token in the Authorization header. For a separate API origin, configure CORS for the owner app's HTTPS origin and its Authorization header.

The backend verifies the Supabase token and derives the user ID from its subject. Authorization uses Parkhood's `user_roles` table with the existing `host` role and the `hosts` row. The adapter no longer checks `app_metadata.role` or sends `requested_role`: after every sign-in it calls `GET /session`, and `POST /session` turns on hosting (the same self-service step as "Become a host" in the ParkFee app). Allow the owner app's address in Supabase's Redirect URLs and in `OWNER_APP_ORIGINS` (see [authentication.md](../../docs/authentication.md)). Return only records belonging to the authenticated owner, with payout and driver contact information minimized for the booking state.

The wire format uses the TypeScript interfaces in [domain.ts](./lib/owner/domain.ts) with UUIDs, integer paise, ISO 8601 timestamps, and independent booking and payment statuses. Weekly schedules use local IST weekdays and HH:mm times, with `overnight` marking a closing time on the next day. Date-bounded booking checks should use half-open intervals.

| Method and route | Body and response |
| --- | --- |
| GET `/workspace` | Return `Workspace` containing the signed-in owner, that owner's listings and bookings, entries, notifications and payout summary. Provision an empty profile on first owner sign-in if necessary. |
| PATCH `/profile` | Accept `{ name, phone, bio, property, permission, submit }`. Return `Owner`. Submission sets verification to pending until reviewed and must preserve status fields controlled by the server. |
| PATCH `/settings` | Accept and return `Preferences`. |
| POST `/support` | Accept `{ message, bookingId? }`. Verify ownership of an attached booking. |
| POST `/parking` | Accept `{ input: ListingInput, intent }` and return `Listing`. Intent is `draft` or `submit`. |
| PATCH `/parking/:id` | Accept `{ input: ListingInput, intent }` and return `Listing`. Intent is `draft`, `submit` or `edit`. Validate storage paths and preserve existing reservations. |
| POST `/parking/:id/status` | Accept `{ status }` with `live`, `paused` or `archived`. Return `Listing`. Going live requires current approval. Reject archiving when confirmed or active reservations exist. |
| PUT `/parking/:id/availability` | Accept `Availability` and return `Listing`. Apply recurring rules, notice, buffer and vacation mode to new reservations. Reject blocks or capacity changes that conflict with confirmed reservations. |
| POST `/parking/assistant` | Accept `{ photos: [{ category, storagePath }] }`. Return `{ title, description, facilities, obstacles, missingPhotos }`. All three lists contain strings. Authorize every image read, use Gemini credentials server-side, and treat all suggestions as unverified. |
| POST `/bookings/:id/actions` | Accept `{ action, credential?, reason?, details? }` and return `Booking`. For `check_in`, require exactly one credential variant described below. |
| GET `/transactions` | Return owner-scoped `Entry[]` from booking, provider and refund records. |
| POST `/payouts/requests` | Request payout through the configured provider using server-side balance, idempotency and settlement eligibility checks. Return 204 on success. |
| POST `/notifications/read` | Accept `{ id? }`. Omit the ID to mark the owner's notifications as read. |
| GET `/notifications/push-key` | Return `{ publicKey }` containing the VAPID public key. |
| POST `/notifications/subscriptions` | Accept the browser's push subscription JSON. Store it against the authenticated owner and device. |
| DELETE `/notifications/subscriptions` | Accept `{ endpoint }` and remove the matching owner/device subscription. |

## Schema integration

| Owner workspace view | Existing sources and integration work |
| --- | --- |
| Owner account | `profiles`, `hosts`, `user_roles` and the host onboarding routes. |
| Listings and availability | `properties`, `parking_spaces`, `parking_images` and the existing host listing API. Map availability, review and pause transitions there. |
| Bookings and earnings | `bookings`, `parking_sessions`, `payments`, refunds and `payouts`. Map `host_payout_paise` to expected earnings and use the persisted parking fee, service fee, tax, commission and refunds for ledger projections. |
| Notifications | `notifications` and `notification_preferences`. The owner app subscribes to `notifications` (filtered by `user_id`, RLS applies; migration 000017 adds it to the `supabase_realtime` publication). |

## Listings and bookings

Photos go to the shared `listing-photos` bucket (public, like Host mode's photos; its policy lets an owner write only under their own folder). The browser compresses and uploads images to `{ownerId}/{photoId}.webp` or PNG when browser WebP encoding is unavailable, and `/parking` saves the paths. Storage policies may grant owner-scoped write and read permissions to that prefix. Persist storage paths. Generate signed URLs for authorised viewers and expose photos to the driver marketplace only through approved eligible listings. Keep exact entry instructions restricted to authorised parties.

Owner booking responses contain only `vehicle.plate_masked` (for example, `KA •••• 4821`), or `null`. Derive it server-side with the Parkhood plate masking rule. Exclude raw plate fields, raw vehicle snapshots and full registration numbers in notification text and push payloads.

Supported booking states are `pending_approval`, `payment_pending`, `confirmed`, `active`, `completed`, `cancelled`, `expired`, `no_show`, and `disputed`. Use `unpaid`, `paid`, `refund_pending`, or `refunded` for the independent payment field. Validate each action transactionally with current state, ownership, vehicle bay and conflicts.

- Approve a pending request into `payment_pending`. Confirm the reservation after payment verification.
- Reject a pending request into `cancelled`. Release its hold.
- Check-in requires a paid, confirmed booking. Allow it from 30 minutes before `starts_at`, inclusive, to the earlier of `ends_at` and 10 minutes after `starts_at`, exclusive. At the driver's deadline, an unclaimed confirmed booking becomes `no_show` with no refund and the bay is released through the shared booking workflow.
- For OTP submit `credential: { method: "otp", otp }`. For QR submit `credential: { method: "qr", qr_payload }`, forwarding the exact string from the driver's `BookingAccess.qr_payload`. The proposed shared format is `parkfee:check-in:v1:<compact signed token>`. Keep the payload opaque to the driver app and coordinate the issuer and verifier together. Bind the signed token to the booking, its validity window and a single-use nonce. Verify server-side, enforce the configured access method, limit attempts and atomically consume the matching `access_credentials` row when the `parking_sessions` entry and booking status are updated. Return `active` only on success.
- The mock adapter accepts the existing `parkfee:mock:<booking UUID>` format for the same booking, plus the existing `parkfee:demo:PF-DEMO<n>` fixture format when the selected fixture has that exact reference. Production must reject demo credentials.
- Confirm departure for an active booking and recognise earnings exactly once from the underlying payment.
- Review extensions on confirmed or active bookings where a request exists. Recheck conflicts and obtain any additional required payment through the shared booking and payment services.
- Cancel an eligible pending or confirmed booking and store the reason. When payment was captured, record and process the applicable refund idempotently. Publish the changed status to the driver experience.

## Earnings, settlements and notifications

Calculate gross, commission, refund deductions and net from real booking and payment records. Expose only masked payout account details and provide an HTTPS provider-hosted account-management URL when available. Use Razorpay Route or another approved marketplace processor for authorised requests and settled balances.

Until Route is set up, a payout request is a record (`PayoutSummary.manual`): ParkFee pays it by bank transfer and marks it paid. ParkFee's commission is 15% of the parking fee (`COMMISSION_BPS` in domain.ts, kept equal to `shared/lib/commission.ts`). Request-to-book drivers pay first, so a `pending_approval` booking is paid and carries `answerBy`; declining or not answering refunds the driver in full.

Publish changes from the existing Supabase Realtime `public.notifications` table, scoped by the recipient and protected by row-level security. Web push accepts a JSON payload with `title`, `body` and an optional relative `href` in the owner app. Booking events, verification and settlement updates originate in the shared backend.
