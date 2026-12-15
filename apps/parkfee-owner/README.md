# ParkFee Owner

A Next.js workspace for homeowners to list parking spaces, manage availability and bookings, and review earnings. It uses INR and Asia/Kolkata throughout. The root page opens the owner dashboard.

## Run locally

Use Node.js 22.18 or newer.

```sh
npm ci
cp .env.example .env.local
npm run dev -- --port 3001
```

Open [ParkFee Owner](http://localhost:3001). In mock mode, a new browser opens a sample owner workspace. Use the profile menu to log out, then create a separate test owner with **Create an owner account**. You can return to the sample account with **Open demo workspace**. Sample state and compressed photos persist in the current browser. Use sample details for local registration.

The mock check-in code is displayed when check-in opens. The demo accepts the driver's `parkfee:mock:<booking-id>` QR for the same booking. The two mock workspaces use separate sample data. Listings submitted by test owners enter review. The pre-approved sample listings let you try pausing and reactivating a space. Transactions and settlements are sample records and payout requests are disabled.

### Linked with the driver app

In mock mode the workspace links with the ParkFee driver app running at `NEXT_PUBLIC_DRIVER_APP_URL` (`http://localhost:3000` in development; start it with `npm run dev` in the repository root). The top bar shows whether it is linked. Live, approved spaces are published to drivers with their photos, prices, hours and rules, and drivers' requests and bookings appear in the dashboard, schedule and notifications, marked **Booked in the ParkFee app**, with their reviews and messages. Approving, declining, checking in with the driver's code or QR, confirming departure and cancelling reach the driver within seconds. Each space's page links to Google Maps for directions to its pin. Set `NEXT_PUBLIC_DRIVER_APP_URL=off` to work alone; a production build links only when the variable is set. Details and limits: [docs/owner-link.md](../../docs/owner-link.md).

## Checks

```sh
npm run typecheck
npm test
npx playwright install chromium
npm run test:e2e
npm run build
```

For an installed local Chrome browser, run `PARKFEE_TEST_CHROME=1 npm run test:e2e`. The browser suite starts its own mock server on port 3200. Use `npm run build && npm start -- --port 3001` to try installation and the offline page on localhost. In deployed environments, service workers and camera access require HTTPS. QR scanning depends on native browser support. Entering the six-digit code works independently of the camera.

Run the owner lint from the Parkhood root with `npm run lint -- apps/parkfee-owner`.

## Integration

Sign-in already works in shared mode: email and password or Google (through Firebase) with the same ParkFee account as the driver app, and the backend turns on hosting on first sign-in. Settings: [docs/authentication.md](../../docs/authentication.md). The workspace itself still needs `/api/owner/workspace` and the other endpoints below.

Shared mode runs against Parkhood's backend: set `NEXT_PUBLIC_APP_MODE=shared`, `NEXT_PUBLIC_API_BASE_URL` (the driver app's `/api`, for example `http://localhost:3000/api`), the Supabase URL and anon key, and the Firebase settings for Google sign-in. The backend serves every endpoint in the [owner API contract](./OWNER_API.md) once migration `000017` has run and `ACCESS_TOKEN_SECRET` is set; setup steps and limits are in [owner-workspace.md](../../docs/owner-workspace.md). Spaces live in the same tables as Host mode of the ParkFee app. The owner application creates no production database.

`lib/owner/domain.ts` defines the owner-facing types and rules. `lib/owner/services.ts` contains the account, inventory, booking, transaction, payout and notification adapters. `components/owner` contains the owner screens and reusable components. Shared auth, real check-in, listing approval, driver updates, payments, live notifications and AI require the corresponding shared services and credentials.
