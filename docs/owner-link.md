# Owner link: the owner app and the driver app, connected (mock mode)

The owner app (`apps/parkfee-owner`) and the driver app (this repository's root) are two Next.js apps. In **shared mode** both are meant to read and write the same Supabase database, so they need nothing from this page. In **mock mode** each one keeps its data in the browser, so until now nothing an owner did reached drivers and the other way round.

The owner link fills that gap for demos and local development. The driver app hosts a small in-process store under `/api/owner-link/*`; the owner app publishes to it and reads from it, and the driver app syncs with it. Nothing here is used in shared mode.

## What goes where

| From the owner app to drivers | From drivers to the owner app |
|---|---|
| Every space except drafts, with title, description, photos (entrance photo kept for after booking), hourly and daily price, weekly hours (overnight hours split across days), vacation mode, blocked dates, buffer and notice, booking length limits, bays, size limits, vehicle types, facilities, access type and entry steps, house rules, and the instant-book setting | Booking requests and bookings on those spaces, with the driver's first name, vehicle and **masked** plate (`KA •••• 4821`), times, payment state, parking fee and the owner's share |
| The owner's own bookings, as busy bays, so drivers can't double book | Check-in and check-out times, cancellations with the reason, no-shows |
| Approve, decline, check in (with the driver's code or QR), mark departed, cancel (with a full refund when paid) | Reviews, messages and issue reports from drivers |
| The owner's name, bio and verification | A completed booking adds an earnings entry once |

Drivers only see spaces that are **live and approved**. A paused or archived space stays out of search; a driver who already booked it keeps the booking. The exact address, entrance photo and entry steps reach a driver only once their booking is confirmed, as with any other space.

Both sides show the change within about 4 seconds: the owner app polls `/version` and refreshes its workspace when it moves; the driver app polls `/driver` while it is open and reloads the screen it shows.

## Running both apps

```bash
# terminal 1: driver app on :3000 (mock mode is the default)
npm install
npm run dev

# terminal 2: owner app on :3001
cd apps/parkfee-owner
npm ci
cp .env.example .env.local   # NEXT_PUBLIC_DRIVER_APP_URL=http://localhost:3000
npm run dev -- --port 3001
```

1. Open the owner app at http://localhost:3001. The top bar shows **Linked to the ParkFee app** (or **ParkFee app not reachable**). The demo workspace has a live space, "Indiranagar Driveway", that takes requests.
2. In the driver app at http://localhost:3000, sign in with the demo account and search near "Indiranagar". The space shows up with the owner's photo and price, marked **Listed in the owner app** on its page.
3. Book it. The driver sees "Arjun sees this request in the owner app". In the owner app, the request shows on the dashboard, under Notifications and in the Schedule.
4. Approve it in the owner app. The driver's booking moves to "Pay now" within a few seconds. After paying, the owner sees it as paid, and the driver sees the address, entry steps and a Google Maps **Navigate** button.
5. Messages and issue reports the driver sends show on the owner's booking page under "From the driver", and as notifications. At check-in, the owner types the driver's six-digit code (shown in the driver app) or scans their QR.

Changing the price, hours or photos of a space in the owner app updates it for drivers. Pausing it takes it out of search.

## Settings

| Variable | App | Default | What it does |
|---|---|---|---|
| `NEXT_PUBLIC_DRIVER_APP_URL` | owner | `http://localhost:3000` in `npm run dev`, unset in a production build | Where the driver app runs. `off` turns the link off. |
| `OWNER_LINK` | driver | on in `npm run dev`, off in a production build | `on` turns the link on in a production build (`npm run build && npm start`). |
| `OWNER_APP_ORIGINS` | driver | none | Extra owner app origins allowed by CORS, comma separated. `localhost`, `127.0.0.1` and `[::1]` on any port are always allowed. |
| `OWNER_LINK_FILE` | driver | `parkfee-owner-link.json` in the OS temp folder | Where the link keeps its state between restarts. `off` keeps it in memory only. |

No new keys and no SQL are needed.

## Limits (it is a mock)

- **Not authenticated.** Like the rest of mock mode, the owner and driver ids are whatever the apps send. That is why the routes are off in production builds unless `OWNER_LINK=on`. Don't turn it on for a public deployment.
- **One server process.** The state lives in the driver app's process, written to one file. It works with `npm run dev` or `npm start` on one machine, not on serverless hosting where requests land on different instances.
- **Several bays.** A slot shows as booked once every bay is taken. The rush-hour line still holds a time for one driver at a time, so on a space with two bays it can be stricter than it needs to be.
- **No cancellation policy in the owner app yet.** Owner-app spaces use the "moderate" policy.
- **Commission.** ParkFee's one rule, 15% of the parking fee (`shared/lib/commission.ts`), as everywhere else.
- **Pay first.** On a request-to-book space the driver pays before the owner sees the request; the owner then has until `answerBy` (15 minutes, never past the start) to accept or decline. A decline or no answer refunds the driver in full, in the driver app (see `docs/owner-answer-and-payouts.md`). Past `answerBy` the link shows the request as expired and refuses a late answer.
- **Extensions** are paid for by the driver in the driver app; the owner gets a notification but is not asked to approve.
- Owner-app spaces show "Joined" as the first time the owner app published.

## Wire format

All routes live in the driver app under `/api/owner-link`, take and return JSON, and answer 404 when the link is off. The types are in `shared/lib/owner-link/types.ts`; the request bodies are checked by `shared/lib/owner-link/schemas.ts`.

| Route | Caller | Body | Returns |
|---|---|---|---|
| `POST /owner` | owner app | `OwnerPublish`: `{ owner, listings, reserved }`, owner app field names; photo URLs are `data:image/...` or `http(s)` | `OwnerView` |
| `GET /owner?owner_id=` | owner app | | `OwnerView`: `{ epoch, version, bookings, notes, listings: [{ id, visibleToDrivers }] }`, bookings in the owner app's `Booking` shape with `linked: true` |
| `POST /bookings/:id/actions` | owner app | `{ owner_id, action, credential?, reason?, details? }`; `action` is `approve`, `reject`, `check_in`, `depart` or `cancel` | the updated booking |
| `POST /driver` | driver app | `DriverPush`: `{ driver, bookings }` with plates already masked | `DriverView`: `{ epoch, version, listings, events }`, listings in the driver app's mock listing shape |
| `POST /notes` | driver app | `{ driver, booking_id, kind: "message" \| "issue", text, category? }` | `{ id }` |
| `GET /version` | both | | `{ epoch, version }` |

Owner actions become numbered events. The driver app applies each one to its booking with the same rule the link uses (`shared/lib/owner-link/transitions.ts`), records the last number it applied on the booking, and sends it back with the next push, so an event is never applied twice. `epoch` changes when the link's state is reset, which makes both apps start over.

The check-in window is the same as the owner app's: from 30 minutes before the start until 10 minutes after it (or the end, if sooner), with the driver's six-digit code or QR. The code reaches the link with the driver's booking but is never sent to the owner app.
