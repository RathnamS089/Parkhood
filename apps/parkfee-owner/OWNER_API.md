# ParkFee owner API contract

The owner adapter calls `${NEXT_PUBLIC_API_BASE_URL}/owner`. Return JSON unless the operation has no response body. Send error responses with a user-facing `message` and an appropriate status such as 400, 401, 403, 404 or 409. The request client sends the Supabase access token in the Authorization header. For a separate API origin, configure CORS for the owner app's HTTPS origin and its Authorization header.

The backend verifies the token, requires the trusted Supabase `app_metadata.role === "owner"` claim and derives the owner ID from the authenticated subject. Registration sends `requested_role: "owner"` in user metadata. Configure a trusted Auth hook or provisioning service to set the role for eligible email registrations and the owner sign-in flow for Google. Never use editable user metadata as an authorization decision. Configure permitted confirmation, Google OAuth and recovery redirects to the owner app. Return only records belonging to the authenticated owner, with payout and driver contact information minimized for the booking state.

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
| POST `/bookings/:id/actions` | Accept `{ action, otp?, reason?, details? }` and return `Booking`. See transition rules below. |
| GET `/transactions` | Return owner-scoped `Entry[]` from booking, provider and refund records. |
| POST `/payouts/requests` | Request payout through the configured provider using server-side balance, idempotency and settlement eligibility checks. Return 204 on success. |
| POST `/notifications/read` | Accept `{ id? }`. Omit the ID to mark the owner's notifications as read. |
| GET `/notifications/push-key` | Return `{ publicKey }` containing the VAPID public key. |
| POST `/notifications/subscriptions` | Accept the browser's push subscription JSON. Store it against the authenticated owner and device. |
| DELETE `/notifications/subscriptions` | Accept `{ endpoint }` and remove the matching owner/device subscription. |

## Listings and bookings

Use a private Supabase Storage bucket named `parking-photos`. The browser compresses and uploads images to `{ownerId}/{photoId}.webp` or PNG when browser WebP encoding is unavailable. Storage policies may grant owner-scoped write and read permissions to that prefix. Persist storage paths. Generate signed URLs for authorised viewers and expose photos to the driver marketplace only through approved eligible listings. Keep exact entry instructions restricted to authorised parties.

Supported booking states are `pending_approval`, `payment_pending`, `confirmed`, `active`, `completed`, `cancelled`, `expired`, `no_show`, and `disputed`. Use `unpaid`, `paid`, `refund_pending`, or `refunded` for the independent payment field. Validate each action transactionally with current state, ownership, vehicle bay and conflicts.

- Approve a pending request into `payment_pending`. Confirm the reservation after payment verification.
- Reject a pending request into `cancelled`. Release its hold.
- Check in a paid, confirmed booking by verifying the supplied OTP server-side, with expiry, attempt limits and replay protection. A supported QR scanner reads the same six-digit code. Return `active` only after successful verification.
- Confirm departure for an active booking and recognise earnings exactly once from the underlying payment.
- Review extensions on confirmed or active bookings where a request exists. Recheck conflicts and obtain any additional required payment through the shared booking and payment services.
- Cancel an eligible pending or confirmed booking and store the reason. When payment was captured, record and process the applicable refund idempotently. Publish the changed status to the driver experience.

## Earnings, settlements and notifications

Calculate gross, commission, refund deductions and net from real booking and payment records. Expose only masked payout account details and provide an HTTPS provider-hosted account-management URL when available. Use Razorpay Route or another approved marketplace processor for authorised requests and settled balances.

Publish owner-scoped changes from the Supabase Realtime `public.owner_notifications` table. Protect subscriptions with row-level security. Web push accepts a JSON payload with `title`, `body` and an optional relative `href` in the owner app. Booking events, verification and settlement updates originate in the shared backend.
