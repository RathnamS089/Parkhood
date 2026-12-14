# Payments (Razorpay)

ParkFee takes payments with [Razorpay Standard Checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/).
Without keys the app keeps its labelled mock payment sheet, so nothing breaks
before keys exist.

## Which payment you get

| Server env | App mode (`NEXT_PUBLIC_APP_MODE`) | What happens at "Proceed to Payment" |
|---|---|---|
| No Razorpay keys | any | Labelled mock sheet. No money moves. |
| `rzp_test_` keys | `mock` (demo data in the browser) | Real Razorpay Checkout in **test mode** for the demo bookings. The server creates the order, checks the signature and Razorpay's record, and refunds on cancellation. No real money. |
| `rzp_test_` or `rzp_live_` keys | `shared` (Supabase) | Full flow on the database: order from the stored booking total, verify, webhook, refunds, host earnings. |
| `rzp_live_` keys | `mock` | Refused. Demo bookings live in the browser, so the server can't trust their price; the app falls back to the mock sheet and logs why. |

## Set it up with test keys

1. Razorpay Dashboard, switch to **Test Mode**, then **Account & Settings → API Keys → Generate Test Key**. You get a Key Id (`rzp_test_…`) and a Key Secret (shown once).
2. Put them in `frontend/.env.local` (and in Vercel → Project → Settings → Environment Variables):
   ```
   RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxxxx
   RAZORPAY_KEY_SECRET=xxxxxxxxxxxxxxxxxxxx
   ```
   Neither is a `NEXT_PUBLIC_` variable. The browser gets only the Key Id, from `GET /api/payments/config`. Never commit either value.
3. Restart the app. Checkout now opens Razorpay's window labelled "Razorpay test mode". Pay with one of Razorpay's [test cards](https://razorpay.com/docs/payments/payments/test-card-details/) (any future expiry, any CVV), then press **Success** on the mock bank page. Press **Failure** to see the declined path.

That is all the demo app (`NEXT_PUBLIC_APP_MODE=mock`) needs.

## Webhook (shared mode)

The webhook is the source of truth: it confirms the booking even if the driver
closes the tab before Checkout's success handler runs, and it records refunds.

1. Deploy first: Razorpay only calls public URLs (not `localhost`, and many tunnel hosts are blocked).
2. Dashboard → **Account & Settings → Webhooks → Add New Webhook** (in Test Mode for test keys):
   - URL: `https://<your-domain>/api/webhooks/razorpay`
   - Secret: any long random string, e.g. `openssl rand -hex 32`
   - Events: `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`, `refund.failed` (add `payment.authorized` if you turn auto-capture off)
3. Set the same secret as `RAZORPAY_WEBHOOK_SECRET`.

In the demo app the webhook only checks the signature and answers "ignored",
because demo bookings aren't in a database.

## Shared mode checklist

- `NEXT_PUBLIC_APP_MODE=shared`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- `CRON_SECRET`, and a daily (or more frequent, on Vercel Pro) cron calling `GET /api/cron/payments` with `Authorization: Bearer $CRON_SECRET`. It re-sends refunds that couldn't reach Razorpay.
- Paste `backend/supabase/migrations/20261210000010_payments.sql` in the Supabase SQL editor (safe to re-run), or use `backend/supabase/setup/dev-reset-and-setup.sql` on a fresh dev project.
- Payments capture automatically by default in Razorpay. If you turn auto-capture off, the server captures on verify and on `payment.authorized`.
- Live keys need Razorpay KYC. Payouts to hosts (Razorpay Route) are Phase 6.

## How it works

```
Driver           Next.js server                         Supabase                 Razorpay
  │ Pay ───────▶ POST /api/driver/payments/orders ─────▶ payment_prepare_order    │
  │              (amount = stored booking total)         (hold still valid?)      │
  │              ─────────────────────────────────────────────────────────────▶ POST /orders
  │              ◀── order_id ─── payment_record_order                            │
  │ Checkout ◀── { order_id, key_id, amount }                                     │
  │ pays in Razorpay's window ───────────────────────────────────────────────────▶│
  │ handler: payment_id, signature                                                │
  │ ──────────▶ POST /api/driver/payments/verify                                  │
  │              HMAC(order_id|payment_id, key secret) ✓                          │
  │              ─────────────────────────────────────────────────────────────▶ GET /payments/:id (captured?)
  │              ─────────────────────────────▶ payment_capture → booking confirmed, host earnings
  │                                                                               │
  │              POST /api/webhooks/razorpay ◀────────────────────────── payment.captured (same capture, idempotent)
```

- **Amounts** always come from the database (or, in the demo app, from the demo store with test keys only, capped at ₹50,000). Integer paise throughout.
- **Signatures**: Checkout's is HMAC-SHA256 of `order_id|payment_id` with the key secret, checked against the order id our server created. The webhook's is HMAC-SHA256 of the raw body with the webhook secret. Both compared in constant time.
- **Idempotency**: `payment_capture` locks the payment row; the second call for the same payment returns `already`. Webhook deliveries are de-duplicated by `x-razorpay-event-id` in `payment_webhook_events`; a delivery that failed is processed again on Razorpay's retry.
- **Late money**: if a payment is captured after the hold expired (or the booking was cancelled), the booking isn't revived; a full refund is opened and sent.
- **Second payment on a paid order**: refunded in full.
- **Cancellation** (`POST /api/driver/bookings/:id/cancel`): the database applies the booking's policy (flexible 1 h / moderate 6 h / strict 24 h for a full refund, then 50% / 50% / 0% of the parking fee until the start), shrinks the host's earnings to what they keep after the 15% commission, opens a refund and the server sends it to Razorpay. The refund's receipt is our refund id, which Razorpay keeps unique per payment, so a retry can't refund twice.
- **Commission**: host earnings are created at confirmation from the booking's snapshot (`commission_paise`, `host_payout_paise`; `platform_config.commission_bps` = 1500, i.e. 15%, the one rule everywhere: `shared/lib/commission.ts`).
- **Request-to-book spaces pay first**: the payment captures into `pending_approval`; the owner accepts (confirmed, earnings created) or declines, and a decline or no answer by the answer-by time opens a full refund (fees included) that the server sends straight away, or `/api/cron/payments` retries. Details, the owner API and payout records: `docs/owner-answer-and-payouts.md`.

## ParkFee cash (cashback rewards)

Every paid booking earns a scratch card. Rules live in `frontend/driver/lib/rewards.ts`:

- The card holds 3 to 10 % of the parking charge, whole rupees, ₹2 to ₹50, fixed per booking. The amount stays hidden until the driver scratches it.
- It unlocks when the driver checks out, so booking and cancelling can't farm it, and expires 180 days later. A booking cancelled or missed before check-out loses its card.
- At checkout the driver can switch on "Use ParkFee cash". It covers everything but the last ₹1 (Razorpay's minimum), soonest-expiring cash first. The cash is held while they pay and given back if the payment fails or the hold runs out.
- Razorpay is only charged the rest, and a cancellation refund goes back the way it came, in proportion: the cash share as ParkFee cash, the rest to the card or UPI.
- ParkFee pays the cashback out of its 15 % commission, so the host's payout doesn't change.

Where it shows: a scratch card on the booking straight after payment, a Rewards page (`/rewards`: balance, cards, history), the checkout toggle, and the booking, receipt and cancel screens.

For now rewards run in the mock/demo app only (`frontend/driver/services/rewards.ts`, ledger in `frontend/driver/services/mock/rewards.ts`). The shared backend has no rewards tables yet, so in shared mode the Rewards tab and the checkout toggle are hidden. Moving it to the database means a `cashback` table (one row per card or returned amount) and a `cash_spends` table (held/used/released, with allocations), with the same rules as the mock.

## Code map

| Path | What |
|---|---|
| `backend/lib/payments/razorpay.ts` | REST client (orders, payments, capture, refunds) and signature checks. No SDK. |
| `backend/lib/payments/settings.ts`, `config.ts` | Which provider and flow this deployment uses |
| `backend/lib/payments/flow.ts` | Shared-mode flow: order, verify, capture, webhook events, cancel, refund retry |
| `backend/lib/payments/demo.ts` | Demo-app flow (test keys only) |
| `backend/routes/api/payments/config` | Public settings for the browser |
| `backend/routes/api/driver/payments/{orders,verify}`, `backend/routes/api/driver/bookings/[id]{,/cancel}` | Shared-mode driver endpoints (contract in `docs/driver-api-contract.md`) |
| `backend/routes/api/payments/demo/{orders,verify,refunds}` | Demo-app endpoints |
| `backend/routes/api/webhooks/razorpay` | Webhook |
| `backend/routes/api/cron/payments` | Refund retry |
| `backend/supabase/migrations/20261210000010_payments.sql` | Database side, all functions service-role only |
| `frontend/driver/services/payment.ts` | Browser side: picks mock sheet or Checkout, opens Checkout |

## Tests

- `npm run test:unit`: signatures (checked against `openssl` output), REST client against an in-memory Razorpay (`backend/tests/unit/payments/fake-razorpay.ts`), provider selection, the demo app paying, failing, cancelling and paying late through the real demo routes.
- `frontend/tests/unit/driver/rewards.test.ts`: cashback amounts, spending and holds, unlock at check-out, expiry, cancellation. `frontend/tests/components/scratch-card.test.tsx`: the card keeps the amount out of the page until it's opened, and opens from the keyboard.
- `npm run test:db`: every SQL function (capture idempotency, 15% earnings split, late-payment refund, extension clash, cancellation refunds for each policy, refund status, webhook de-duplication, permissions) and the flow end to end, including the webhook route.
