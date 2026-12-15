# Pay first, the owner answers, payouts are records

How a booking on a request-to-book space works, what the owner earns from it,
and how payouts are recorded. Same rules in the shared backend (Supabase +
Razorpay), the mock driver side, the owner link and Host mode's demo.

## The flow

```
driver                      ParkFee                              owner
  │ picks a time on a request-to-book space                        │
  │ ──▶ booking payment_pending, needs_approval, 10-minute hold    │
  │ pays (Razorpay or mock)                                        │
  │ ──▶ payment_capture: pending_approval,                         │
  │     hold_expires_at = answer-by                                │
  │     ("Paid. Waiting for <owner>")      ──▶ "New paid booking request, accept by HH:MM"
  │                                                                │
  │                       accept ◀──────────────────────────────── │
  │ ◀── confirmed, host earnings created ("<owner> accepted. You're booked")
  │                                                                │
  │                       decline ◀─────────────────────────────── │
  │ ◀── cancelled (by owner), full refund incl. fees ("<owner> declined your request")
  │                                                                │
  │     no answer by answer-by                                     │
  │ ◀── expired, full refund ("No answer from <owner>")  ──▶ "Request expired, driver refunded"
```

- **Answer-by** is `owner_answer_minutes` after payment (15 by default,
  `platform_config`), and never later than the start. A payment that arrives
  when it's already too close to the start isn't booked and is refunded in
  full, like any late payment.
- **Accept** confirms the booking, unlocks the address and entry steps, and
  creates the owner's earnings row. **Decline** or **no answer** refunds
  everything the driver paid (parking fee, platform fee and GST) and frees
  the time at once.
- **The driver can withdraw** a paid request before the owner answers; that
  is always a full refund, whatever the cancellation policy says.
- Instant-book spaces don't change: pay, and the booking is confirmed.
- Requests made before this change (unpaid `pending_approval`) still work the
  old way: accepting starts a 10-minute payment hold.

### Live updates for the driver

The booking page polls every 4 seconds while a request waits (and the bookings
routes expire lapsed requests before answering), so it flips to "accepted",
"declined" or "no answer" on its own, with a countdown to the answer-by time.
In mock mode the owner link pushes the owner's answer to the driver app the
same way (`docs/owner-link.md`), and demo spaces have "Simulate accept" and
"Simulate decline" buttons.

## Shared backend

Migration `20261214000016_owner_answer_payouts.sql` (run it after `000013`,
re-runnable):

| Function | What |
|---|---|
| `driver_booking_create` | Request-to-book now starts `payment_pending` with a 10-minute hold and `needs_approval = true`. No owner notification until it's paid. |
| `payment_capture` | A paid request becomes `pending_approval` with the answer-by time, and notifies both sides. |
| `owner_booking_answer(booking, host, accept, reason)` | Accept or decline, checked against the owner and the answer-by time. Returns the refund to send on a decline. |
| `owner_requests_expire(host?, driver?)` | Expires unanswered requests and opens their refunds. Idempotent and safe to run concurrently (`skip locked`). |
| `booking_request_close` | The shared decline/expiry step: status, earnings reversal, full refund, notifications. |
| `booking_cancel_by_driver` | Withdrawing a paid request refunds everything. |
| `owner_bookings_json`, `owner_earnings_json` | What the owner API returns (raw plate stays on the server; it's masked before it leaves). |
| `host_earnings_release`, `owner_payout_request`, `payout_mark` | The payout ledger (below). |

Expiry runs lazily (driver booking routes and the owner's bookings route call
it first) and from `/api/cron/payments`, which also retries unsent refunds.
With `pg_cron` you can also run `select public.owner_requests_expire();`
every minute; the refunds it opens are sent by the next cron call.

### Owner API

Same paths and JSON as [owner-api.md](owner-api.md) (bare JSON, errors as
`{ message }`). Signed in with the app's session cookie, same origin (or a
Supabase access token as `Authorization: Bearer` from a client without a
browser origin); the caller must be a host.

| Route | What |
|---|---|
| `GET /api/owner/bookings` | The owner's bookings, plates masked, `answerBy` on waiting requests |
| `POST /api/owner/bookings/:id/actions` | `{ action: "approve" \| "reject", reason? }`. 409 when it's no longer waiting or ran out. Check-in, departure and cancel: [owner-workspace.md](owner-workspace.md). |
| `GET /api/owner/transactions` | Ledger entries |
| `GET /api/owner/payouts` | `{ entries, payout }`: balance lines, payout history, commission and hold hours |
| `POST /api/owner/payouts/requests` | Records a payout of everything ready (204). 409 while one is open or nothing is ready. |

Host mode uses these routes: `/host` shows waiting requests with Accept and
Decline, `/host/revenue` and `/host/transactions` show the ledger, and
`/host/payouts` lets the host request a payout.

## Commission

One rule: ParkFee keeps **15% of the parking fee** (`commission_bps` = 1500),
rounded to the paisa; the owner keeps the rest. The platform fee and GST are
ParkFee's. The database (`platform_config.commission_bps`) is the source of
truth; `shared/lib/commission.ts` is the default for code without a database
(mock adapters, owner link, admin demo, Host mode through
`shared/owner/domain.ts`). `shared/tests/unit/commission.test.ts` fails if
any of them differ. The owner link's old 10% is gone.

## Earnings and payouts

Each paid, confirmed booking gets a ledger entry (`host_earnings`):

| Status (DB / Host mode) | Meaning |
|---|---|
| `pending` / Not ready yet | The stay hasn't ended, or ended less than `payout_hold_hours` (24) ago |
| `eligible` / Ready to pay out | Can go into a payout |
| `in_payout` / Requested | In a payout ParkFee hasn't paid yet |
| `paid` / Paid out | Paid |
| `reversed` / Refunded | Fully refunded; nothing earned |

A late driver cancellation keeps the owner's share of what wasn't refunded,
less 15%. A full refund (owner declined, cancelled, or no answer) reverses it.

**Payouts are records, not bank transfers.** Requesting a payout creates a
`payouts` row with everything that's ready and marks those entries
`in_payout`. No money moves: real automatic payouts need Razorpay Route
(linked accounts for each owner), which needs Razorpay to enable Route on the
account and each owner to finish KYC. Until then ParkFee pays each request by
bank transfer and records it:

```sql
-- after the transfer has gone (service role, e.g. the SQL editor)
select public.payout_mark('<payout id>', 'processed', '<bank UTR>');
-- or, if it bounced: the entries go back to "ready to pay out"
select public.payout_mark('<payout id>', 'failed', null);
```

The owner gets a "Payout sent" notification when it's marked processed. In
Host mode's demo the same thing is a **Mark as sent (demo)** button.

## Tests

- `backend/tests/db/owner-answer.test.ts`: the SQL flow on a real Postgres
  (`npm run test:db`): request, accept, decline, expiry, late answers,
  withdrawal, permissions, earnings and payouts.
- `backend/tests/unit/owner/flow.test.ts`: row mapping for the owner API.
- `frontend/tests/unit/driver/services.test.ts`: the mock driver app's pay
  first, accept, decline, expiry and withdrawal.
- `backend/tests/unit/owner-link/owner-link.test.ts`: the owner link with paid
  requests and answer-by.
- `frontend/tests/unit/host/*.test.ts`: Host mode's ledger, payouts, check-in
  and request notifications in mock mode (`npm run test:unit`), and
  `frontend/tests/e2e/host.spec.ts` for the screens (`npm run test:e2e`).
- `shared/tests/unit/commission.test.ts`: one commission everywhere.
