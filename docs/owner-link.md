# Owner link: Host mode and driving, connected (mock mode)

Driving and Host mode (`/host`) are one app with one login. In **shared mode** both read and write the same Supabase database, so they need nothing from this page. In **mock mode** each side keeps its demo data in the browser (the driver side in `parkfee.mock.v1`, Host mode in `parkfee.host.v1:<account id>`), so without help nothing a host did would reach drivers, and two people on two devices would never see each other's bookings.

The owner link fills that gap for demos and local development. The app's server keeps a small in-process store under `/api/owner-link/*` (same origin only); Host mode publishes to it and reads from it (`frontend/host/link.ts`), and the driver side syncs with it (`frontend/driver/services/owner-link.ts`). Nothing here is used in shared mode.

## What goes where

| From Host mode to drivers | From drivers to Host mode |
|---|---|
| Every space except drafts, with title, description, photos (entrance photo kept for after booking), hourly and daily price, weekly hours (overnight hours split across days), vacation mode, blocked dates, buffer and notice, booking length limits, bays, size limits, vehicle types, facilities, access type and entry steps, house rules, and the instant-book setting | Booking requests and bookings on those spaces, with the driver's first name, vehicle and **masked** plate (`KA •••• 4821`), times, parking fee and the cash (due, received or not received) |
| The owner's own bookings, as busy bays, so drivers can't double book | Check-in and check-out times, cancellations with the reason, no-shows |
| Approve, decline, check in (with the driver's code or QR), mark the cash received or not received, mark departed, cancel | Reviews, messages and issue reports from drivers |
| The owner's name, bio and verification | A driver's check-in tells the owner to collect the cash |

Drivers only see spaces that are **live and approved**. A paused or archived space stays out of search; a driver who already booked it keeps the booking. The exact address, entrance photo and entry steps reach a driver only once their booking is confirmed, as with any other space.

Both sides show the change within about 4 seconds: Host mode polls `/version` and refreshes its workspace when it moves; the driver side polls `/driver` while it is open and reloads the screen it shows.

## Trying it

```bash
npm install
npm run dev          # http://localhost:3000, mock mode is the default
```

1. Sign in with the demo account (`driver@parkfee.dev`) and press **Host** in the top bar (on a phone: Profile → **Switch to hosting**). The demo account hosts a live space, "Indiranagar Driveway", that takes requests.
2. In another browser (or a private window, or a phone on the same network), sign in with another account and search near "Indiranagar". The space shows up with the host's photo and price, marked **Listed by a host** on its page.
3. Book it. The driver sees "Demo sees this request in Host mode". In Host mode, the request shows on the dashboard, under Notifications and in the Schedule.
4. Accept it. The driver's booking is confirmed within a few seconds, with the address, entry steps and a Google Maps **Navigate** button.
5. Messages and issue reports the driver sends show on the host's booking page under "From the driver", and as notifications. At check-in, the host types the driver's six-digit code (shown on the driver's booking) or scans their QR.

Changing the price, hours or photos of a space in Host mode updates it for drivers. Pausing it takes it out of search. The same account can also drive: a host's own space shows in their own search like anyone else's.

## Settings

| Variable | Default | What it does |
|---|---|---|
| `OWNER_LINK` | on in `npm run dev`, off in a production build | `on` turns the link on in a production build (`npm run build && npm start`). Off, the routes answer 404 and Host mode works on its own. |
| `OWNER_LINK_FILE` | `parkfee-owner-link.json` in the OS temp folder | Where the link keeps its state between restarts. `off` keeps it in memory only. |

No keys, no SQL and no second address: it runs on the app's own origin.

## Limits (it is a mock)

- **Not authenticated.** Like the rest of mock mode, the owner and driver ids are whatever the browser sends. That is why the routes are off in production builds unless `OWNER_LINK=on`. Don't turn it on for a public deployment.
- **One server process.** The state lives in the app's server process, written to one file. It works with `npm run dev` or `npm start` on one machine, not on serverless hosting where requests land on different instances.
- **Several bays.** A slot shows as booked once every bay is taken. The rush-hour line still holds a time for one driver at a time, so on a space with two bays it can be stricter than it needs to be.
- **No cancellation policy in Host mode's form yet.** Hosted demo spaces use the "moderate" policy.
- **Cash on arrival.** Nothing is paid in the app and ParkFee takes no commission ([cash-payments.md](cash-payments.md)). The driver's check-in reaches Host mode as "<driver> arrived: collect ₹X cash"; the owner's Cash received / Not received goes back to the driver's booking.
- **Requests.** The owner has until `answerBy` (15 minutes, never past the start) to accept or decline. A decline or no answer frees the time; nothing was paid. Past `answerBy` the link shows the request as expired and refuses a late answer.
- **Extensions** are confirmed when the time is free; the host gets a notification to collect the extra cash and is not asked to approve.
- Hosted demo spaces show "Joined" as the first time Host mode published them.

## Wire format

All routes live under `/api/owner-link`, same origin only, take and return JSON, and answer 404 when the link is off. The types are in `shared/lib/owner-link/types.ts`; the request bodies are checked by `shared/lib/owner-link/schemas.ts`.

| Route | Caller | Body | Returns |
|---|---|---|---|
| `POST /owner` | Host mode | `OwnerPublish`: `{ owner, listings, reserved }`, host workspace field names; photo URLs are `data:image/...` or `http(s)` | `OwnerView` |
| `GET /owner?owner_id=` | Host mode | | `OwnerView`: `{ epoch, version, bookings, notes, listings: [{ id, visibleToDrivers }] }`, bookings in the host workspace's `Booking` shape with `linked: true` |
| `POST /bookings/:id/actions` | Host mode | `{ owner_id, action, credential?, reason?, details? }`; `action` is `approve`, `reject`, `check_in`, `depart` or `cancel` | the updated booking |
| `POST /driver` | driver side | `DriverPush`: `{ driver, bookings }` with plates already masked | `DriverView`: `{ epoch, version, listings, events }`, listings in the driver side's mock listing shape |
| `POST /notes` | driver side | `{ driver, booking_id, kind: "message" \| "issue", text, category? }` | `{ id }` |
| `GET /version` | both | | `{ epoch, version }` |

Host actions become numbered events. The driver side applies each one to its booking with the same rule the link uses (`shared/lib/owner-link/transitions.ts`), records the last number it applied on the booking, and sends it back with the next push, so an event is never applied twice. `epoch` changes when the link's state is reset, which makes both sides start over.

The check-in window is the same as everywhere else: from 30 minutes before the start until 10 minutes after it (or the end, if sooner), with the driver's six-digit code or QR. The code reaches the link with the driver's booking but is never sent to Host mode.
