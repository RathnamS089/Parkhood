# Cash on arrival

ParkFee takes no money. The driver books in the app, drives to the space and
hands the owner the price **in cash** when they arrive. The owner gets a
notification the moment the driver checks in ("Driver arrived: collect ₹X
cash"), takes the cash and taps **Cash received**; the driver sees it on their
booking. If the driver doesn't pay, the owner taps **Not received** and
ParkFee support gets a dispute to follow up. There are no cash rewards, no
cashback, no refunds and no payouts. It runs on trust.

The same rules hold in the shared backend (Supabase), the mock driver app, the
owner link (mock mode) and Host mode's demo workspace.

## The flow

```
driver                         ParkFee                               owner (Host mode, /host)
  │ picks a time, sees "Pay cash to the owner on arrival: ₹X"         │
  │ Confirm booking / Send request (nothing is paid)                  │
  │ ──▶ instant space: confirmed         ──▶ "New booking … collect ₹X in cash when they arrive"
  │ ──▶ request space: pending_approval  ──▶ "New booking request … accept by HH:MM"
  │                                                                   │
  │                          accept ◀─────────────────────────────────│
  │ ◀── confirmed ("Pay <owner> ₹X in cash when you arrive")          │
  │                          decline / no answer by answer-by         │
  │ ◀── cancelled / expired ("You haven't paid anything")             │
  │                                                                   │
  │ arrives, checks in (self check-in, or the owner enters the code)  │
  │ ──▶ active, cash due                 ──▶ "Driver arrived: collect ₹X cash"
  │ hands over the cash ─────────────────────────────────────────────▶│
  │                          Cash received ◀──────────────────────────│
  │ ◀── "Cash received" (the driver's booking shows it settled)       │
  │                          Not received ◀───────────────────────────│
  │ ◀── "<owner> says the cash wasn't received"  ──▶ dispute for ParkFee support
```

- **Nothing is paid in the app.** Checkout is a review: the booking is made
  when the driver taps **Confirm booking** (instant spaces) or **Send
  request** (request-to-book spaces). ParkFee adds no platform fee and no
  GST; the price shown is what the driver hands over.
- **Request to book** still works: the owner has `owner_answer_minutes` (15 by
  default, never past the start) to accept. A decline or no answer frees the
  time; there is nothing to refund.
- **Cancelling** is free for the driver before the start, and an owner can
  cancel a confirmed booking with a reason. Either way nothing is owed.
  A no-show owes nothing either.
- **The amount** is the booking's price plus approved extensions plus any
  overstay (`booking_cash_json`). Extending a stay adds to it; the extra is
  paid in cash too, and the owner gets "Parking extended: collect ₹Y more".
- **Cash status** on every booking: `due` (owed, or will be on arrival),
  `received` (the owner marked it), `not_received` (the owner reported it),
  `none` (the booking never went ahead: cancelled, declined, expired, no-show).
- **Not received** can be reported once, from `due`. The owner can still mark
  it received later (the driver paid after all); that closes the dispute.

## Commission and payouts

There aren't any. The cash goes straight from the driver to the owner, so the
platform never holds it: `platform_config.commission_bps` is `0`, every
booking's `commission_paise` is 0 and `host_payout_paise` equals the price.
Host mode's **Earnings** page is a cash ledger (collected, to collect,
reported not received), not a balance waiting to be paid out.

If ParkFee wants a cut later it needs one of: online payments again (a gateway
with split settlements, e.g. Razorpay Route), or invoicing owners for a
commission on the cash they marked received. Neither is built.

## Shared backend

Migration `20261215000018_cash_on_arrival.sql` (after `000017`; it checks the
functions it needs exist first):

| What | Change |
|---|---|
| `bookings.cash_status`, `cash_received_at`, `cash_reported_at` | New columns. Completed bookings that were paid online are marked `received`. |
| `platform_config.commission_bps` | `0` |
| `payment_pending` bookings and extensions | Expired (nothing can pay them now) |
| `driver_booking_create` | No fees allowed (total = parking fee). Instant: confirmed at once and both sides notified. Request: `pending_approval` with the answer-by time. |
| `booking_request_close`, `owner_booking_answer` | Accept, decline and expiry without refunds |
| `booking_cancel_by_driver`, `booking_cancel_by_host` | Free cancellation, no refunds |
| `booking_check_in`, `owner_booking_check_in` | The arrival notifications: the owner's "Driver arrived: collect ₹X cash" (kind `cash`), the driver's "Pay <owner> ₹X in cash now" |
| `booking_extend` | Confirms an extension at once when the time is free (no payment step) |
| `owner_booking_cash(booking, host, received, note)` | Cash received / not received, with the dispute and notifications |
| `booking_cash_json`, `format_inr` | The cash read model and "₹120" formatting |
| `driver_booking_json`, `owner_bookings_json`, `admin_booking_json` | Carry `cash`; no payment or refund fields |
| `admin_disputes`, `admin_dispute_action`, `admin_live` | Disputes resolve or close with a note (no refund action); the live view shows waiting requests instead of payment holds |
| Payment, refund, webhook, earnings and payout functions | Dropped. Their tables (`payments`, `refunds`, `host_earnings`, `payouts`, …) stay as history. |

### API

| Route | What |
|---|---|
| `POST /api/driver/bookings` | Books (or requests) without payment. The `Booking` has `cash: { amount_paise, status, received_at, reported_at }`. |
| `POST /api/driver/bookings/:id/extension` | `{ new_ends_at }`: extends at once when the time is free; the extra is added to the cash. 409 when it isn't free. |
| `POST /api/driver/bookings/:id/cancel` | Free before the start |
| `POST /api/owner/bookings/:id/actions` | `{ action: "cash_received" }` or `{ action: "cash_not_received", reason? }`, plus approve, reject, check_in, depart, cancel ([owner-workspace.md](owner-workspace.md)). Cash errors (409): `not_arrived`, `already_received`, `already_reported`, `nothing_owed`. |
| `GET /api/owner/transactions` | The cash ledger |
| `POST /api/admin/disputes/:id` | `{ action: "investigate" \| "resolve" \| "reject", note }` (a note is needed to resolve or close) |

Removed: `/api/payments/*`, `/api/driver/payments/*`, `/api/webhooks/razorpay`,
`/api/cron/payments`, `/api/owner/payouts*`, `/api/admin/refunds`,
`/api/admin/payments-status`. The `RAZORPAY_*` variables are no longer read.

## Mock mode

- Driver app: bookings live in the browser (`parkfee.mock.v1`). On a demo
  space's booking page, **Simulate owner: cash received (mock)** and
  **Simulate: not received (mock)** stand in for the owner.
- Host mode (`/host`, demo driver account): the sample workspace has an
  arrived driver to collect from and a cash history with one "not received"
  report. Check a driver in with the demo code `482901`, then **Cash
  received** or **Not received**.
- Owner link: the owner's cash actions go to the driver's booking, and the
  driver's check-in reaches Host mode as the arrival notification.
- Admin (`/admin`): the cash page and the disputes queue, with a host's "cash
  not received" report.

## Code map

| Path | What |
|---|---|
| `frontend/driver/lib/cash.ts` | Driver copy for the cash states |
| `frontend/components/driver/screens/{checkout,booking-details,check-in,active,check-out}.tsx` | Where the driver sees the cash |
| `frontend/components/host/workspace/{dashboard,schedule,earnings}.tsx` | Collect cash, Cash received / Not received, the ledger |
| `shared/owner/domain.ts` | `canAct` cash rules, `collectNow`, `cashEntries` |
| `shared/lib/owner-link/transitions.ts` | The owner link's cash actions |
| `backend/lib/owner/flow.ts` | `markCash` (shared mode) |
| `frontend/admin/mock.ts`, `shared/admin/lib.ts` | Admin cash buckets and disputes |

## Tests

- `npm run test:db`: `backend/tests/db/{driver-bookings,owner-answer,owner-workspace,admin}.test.ts` cover booking without payment, fees refused, the check-in notification, cash received / not received / dispute, extensions, cancellation, and that no payment function is left.
- `npm run test:unit`: the owner flow's `markCash` errors, the owner link's cash actions, Host mode's ledger and mock engine, the driver services, admin cash buckets.
- `npm run test:e2e`: `driver-flow.spec.ts` (book, check in, cash received), `host.spec.ts` (arrival notice, Cash received, Not received), `admin.spec.ts` (cash dispute), `rush.spec.ts` (booking at checkout in a rush).
