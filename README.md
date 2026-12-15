# ParkFee

Peer-to-peer parking marketplace for Bengaluru. Homeowners rent out unused parking by the hour, day, week or month; drivers find, book, pay for and access it.

Architecture, data model, build phases and status: **[docs/PLAN.md](docs/PLAN.md)**.

> Status: the driver app (search → book → pay → check in → extend → check out → review) runs end to end in **mock mode** with no keys. Shared-backend mode needs the booking endpoints in [docs/driver-api-contract.md](docs/driver-api-contract.md). Hosting screens need Supabase.

## Try the driver app in 2 minutes (no keys)

```bash
npm install
npm run dev            # NEXT_PUBLIC_APP_MODE defaults to mock
```

Open http://localhost:3000, tap **Sign in** and use the demo account **driver@parkfee.dev / ParkFee2026** (or create your own; mock accounts live in your browser). Search a place such as "Jayanagar Metro", pick a space, choose a time on the timeline and pay with the **simulated** provider. Everything in mock mode is labelled: no money moves, addresses are demo addresses, and Settings → "Reset mock data" starts over. The app installs as a PWA from the browser menu.

### Rush hour (the booking line)

Busy spaces get a waiting line, like a ticketing site's waiting room: a few drivers choose at a time (10 by default, each with a 3-minute turn), everyone else sees their place in line and an ETA, and a time someone is paying for shows as "On hold" to everyone else until it is paid or released (10-minute hold). Open the same instant-book space in two browsers and press Continue in one to see the hold appear on the other's timeline.

### Admin space (operations team)

`/admin` is the third role, next to driver and host. On the sign-in page in mock mode, press **sign in as admin** (or use **admin@parkfee.dev / ParkFee2026**). It has six pages: an overview, listing approval (approve and publish, or send back with a note), disputes and manual refunds, commission and host payouts with the Razorpay status, users (suspend and lift), and a read-only live view of holds, people parked, arrivals and the booking lines. In mock mode the other drivers, hosts, waiting listings and payout history are invented and labelled "Demo data". What you do still reaches the demo driver in the same browser: a refund shows up in their notifications, a suspension stops their sign-in, and a suspended host's spaces leave search. In shared mode the pages read `/api/admin/*`, which calls the `admin_*` SQL functions in `000012_admin.sql` with the admin's own session (each one checks the admin role and writes `audit_logs`). Refunds go through the same refund rows as cancellations and are sent to Razorpay when the keys are set, and suspending also bans the Supabase sign-in.

### Driver app modes

| `NEXT_PUBLIC_APP_MODE` | Data | Auth | Payments |
|---|---|---|---|
| `mock` (default) | demo listings in `shared/mock`, bookings saved in localStorage by `frontend/driver/services/mock` | mock email/password, mock Google | simulated provider, labelled "Mock payment" |
| `shared` | shared backend at `NEXT_PUBLIC_API_BASE_URL` | Supabase (email/password), Google through Firebase | Razorpay Checkout; the server creates and verifies orders |

UI code only imports `@/driver/services`; each service has a mock and a shared adapter with the same interface (`authService`, `parkingService`, `availabilityService`, `bookingService`, `paymentService`, `vehicleService`, `notificationService`, `reviewService`, `placesService`). The driver app has no map: spaces show as photos, and public lots as street photos taken at each lot (see `npm run data:seed-lots`). Without a Google Maps key, place search uses Photon (OpenStreetMap) with an offline Bengaluru list as the fallback.

## Try the owner demo

The [ParkFee Owner workspace](./apps/parkfee-owner/README.md) runs as a separate app from this repository. It includes a local demo and a shared API integration contract.

Run both in mock mode and they are linked: start this app with `npm run dev` (port 3000) and the owner app with `npm run dev -- --port 3001` in `apps/parkfee-owner`. The owner's live spaces (photos, prices, hours, rules) then show up in driver search, and drivers' requests, bookings, reviews and messages show up in the owner app, where the owner approves, checks drivers in and cancels. How it works, the settings and its limits: [docs/owner-link.md](docs/owner-link.md). Every space and public lot also has a Google Maps directions link (no key needed): to the approximate area before booking, to the exact spot once a booking is confirmed.

## Stack
Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Radix primitives · Framer Motion · Lucide · React Hook Form · Zod · sonner · Supabase (Postgres + PostGIS, Auth, Storage, Realtime, RLS) · Vitest · Playwright. Planned: Google Maps, Razorpay, Gemini, Resend, Web Push, Vercel.

## Run locally

1. **Install**: Node 20+ then `npm install`.
2. **Create a Supabase project** at supabase.com (free tier is fine). From Project Settings → API copy the URL, the `anon` key and the `service_role` key.
3. **Environment**: `cp frontend/.env.example frontend/.env.local` and fill in the three Supabase values. Everything else is optional for Phase 1. Env files live in `frontend/` because that is where the Next.js app is; a leftover `.env.local` in the repo root is ignored (the dev server prints a warning).
4. **Apply the database migrations**, either:
   - Supabase CLI (the `supabase/` folder is inside `backend/`): `npx supabase link --workdir backend --project-ref <ref>` then `npx supabase db push --workdir backend`, or
   - Dashboard (simplest): open SQL Editor, paste all of `backend/supabase/setup/dev-reset-and-setup.sql` and run it once. It wipes the `public` schema first, so only use it on a project with no real data. It runs as one transaction and can be re-run safely. Rebuild it after changing migrations with `./backend/scripts/build-setup-sql.sh`.
   - Optional demo listings: run `backend/supabase/seed.sql` the same way.
5. **Auth settings** (Supabase → Authentication), details in [docs/authentication.md](docs/authentication.md):
   - URL Configuration: Site URL `http://localhost:3000` (and your Vercel URL later); add `http://localhost:3000/**` and `https://<your-domain>/**` to Redirect URLs (that covers `/auth/confirm` and `/auth/callback`).
   - Emails → Confirm signup: link to `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next={{ .RedirectTo }}` so confirmation works on any device. The default template also works, in the same browser.
   - Email confirmations are on by default; leave them on.
6. `npm run dev` and open http://localhost:3000.
7. **Make yourself admin**: sign up, then run `backend/supabase/scripts/grant-admin.sql` in the SQL editor with your email.

### Google sign-in (Firebase)
Google sign-in goes through Firebase Authentication, for the driver app and the owner app alike; the account, roles and session stay in Supabase. Create a Firebase project, turn on Google under Authentication → Sign-in method, add a Web app and copy its `apiKey`, `authDomain`, `projectId` and `appId` into `NEXT_PUBLIC_FIREBASE_*` (both apps). `SUPABASE_SERVICE_ROLE_KEY` must be set on the server. Step by step, with the authorized domains and the owner app settings: [docs/authentication.md](docs/authentication.md).

Without Firebase you can still use Supabase's own Google provider: Google Cloud OAuth client with redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`, client id/secret in Supabase → Authentication → Providers → Google, then `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true`.

### Owner app on the real backend
The owner app (`apps/parkfee-owner`) uses the same accounts and spaces. Run migration `000017_owner_workspace.sql` (it's in the one-paste setup SQL too), set `ACCESS_TOKEN_SECRET` (`openssl rand -hex 32`) for check-in codes, and point the owner app at this app's API with `NEXT_PUBLIC_APP_MODE=shared` and `NEXT_PUBLIC_API_BASE_URL=http://localhost:3000/api`. Details: [docs/owner-workspace.md](docs/owner-workspace.md).

### Phone OTP (optional)
Configure an SMS provider in Supabase → Authentication → Providers → Phone (Indian numbers need DLT-registered templates). Then set `NEXT_PUBLIC_PHONE_AUTH_ENABLED=true`.

## Tests

```bash
npm run test:unit        # unit + component tests (pricing, slots, search, rules, mock services lifecycle, auth screens)
npm run test:e2e         # Playwright: full driver flow, a 3-browser rush-hour test and the admin space, phone (Pixel 7) and desktop, mock mode
npm test                 # everything vitest finds, including the database tests below
npm run test:db          # database tests: needs a local Postgres 15+ with PostGIS
```

Tests live next to the code they cover: `frontend/tests` (unit, component, Playwright e2e), `backend/tests` (`db/` and server `unit/`), `shared/tests`. The configs (`vitest.config.ts`, `playwright.config.ts`, `eslint.config.mjs`) stay in the repo root and cover all three.

`test:e2e` starts the frontend's `next dev` on port 3100 in mock mode (or reuses one already running). It uses the Chromium that Playwright finds; run `npx playwright install chromium` once if you have none.

`test:db` recreates a throwaway database `parkfee_test`, loads a small Supabase stand-in (`backend/supabase/tests/supabase_shim.sql`: roles, `auth.uid()`, storage tables) and every migration, then checks RLS, role security, listing verification gating, address privacy, overlap prevention under concurrency, buffers, hold expiry, the booking state machine, review rules, the rush-hour line (simultaneous holds and joins) and the admin functions (role checks, suspensions, refunds, disputes). Configure with `PSQL_ADMIN` (default `psql -U postgres -h localhost`) and `TEST_DATABASE_URL`.

## Deploy (Vercel)
Import the repo in Vercel and set **Root Directory** to `frontend` (the Next.js app). The repo is an npm workspace, so Vercel installs from the repo root; keep "Include source files outside of the Root Directory in the Build Step" on (Project Settings → Build and Deployment → Root Directory), because the app compiles `../backend` and `../shared`. Add the variables from `frontend/.env.example`, deploy, then add the production URL to Supabase's Site URL and Redirect URLs. Cron jobs and webhooks are documented in the phase that adds them.

## Project layout

The repo is split into three folders. There is still one Next.js app and one deploy: route handlers have to be registered inside Next's `app/` folder and the backend runs in the same server, so `backend/` is a separate folder with a lint-enforced boundary, not a separate service.

```
frontend/                the Next.js app (npm workspace "parkfee-frontend"); `npm run dev` runs it
  app/                   App Router pages and layouts
    (marketing)          landing + legal pages ("/" shows the driver home when signed in)
    (account)            driver sign in, register, forgot/reset password, onboarding
    (driver)             driver app: explore, parking/[id], availability, checkout, bookings, vehicles, saved, profile…
    (app)                host screens and the full listing review page (shared backend only)
    (admin)              admin space: overview, listings, disputes, money, users, live
    api/**/route.ts      one line each: re-exports the handler from backend/routes/api/**
    auth/**/route.ts     same, for the Supabase auth callbacks
  components/            UI: driver kit, shell and screens, admin, listings, marketing
  driver/                driver hooks, UI helpers (lib), service layer with mock + shared adapters
  admin/                 admin service layer (mock + shared adapters)
  lib/                   cn() and the browser Supabase client
  content/               legal copy, vehicle catalog
  public/                static files, icons, 3D models, demo place views
  proxy.ts               refreshes the Supabase session and gates app routes
  scripts/               icon generator, vehicle model packer
  tests/                 unit, component and Playwright e2e tests
backend/                 server-only code, compiled into the Next.js app
  routes/                route handler logic: routes/api/search/handler.ts serves /api/search
  lib/                   API helpers, auth guards, server env, rate limit, Supabase server/admin clients,
                         payments (Razorpay), rush line engine, admin queries, listing data, AI assistant,
                         driver booking flow (bookings/), public lots source, owner-app link store
  content/               osm-parking.json, the OpenStreetMap snapshot of Bengaluru's public lots
  supabase/              migrations, seed, one-paste setup SQL, grant-admin script, test shim
  scripts/               build-setup-sql.sh, db-test-reset.sh, fetch-osm-parking.mjs, seed-public-lots.mjs
  tests/                 database tests (db/) and server unit tests (unit/)
shared/                  code both sides use: types (db, driver API, admin), app config and RULES,
                         time and labels, env, validation, pricing, plates, password, fit, places,
                         rush types, Google Maps links, public lot and Photon helpers, owner-link types,
                         mock-mode demo spaces and owner-app spaces (mock/)
apps/parkfee-owner/      the separate owner app (its own package and lockfile)
docs/                    PLAN.md (architecture and phases), driver API contract, payments
```

Rules of the road:

- Import aliases: `@/` is `frontend/`, `@backend/` is `backend/`, `@shared/` is `shared/`.
- `frontend/` may import `@backend/` only from server code: route files, server components and `proxy.ts`. `backend/` imports `@shared/` only, and `shared/` imports neither. `npm run lint` enforces the last two; tests may cross.
- A new endpoint is two files: `backend/routes/api/<path>/handler.ts` with the `GET`/`POST`/… functions, and `frontend/app/api/<path>/route.ts` containing `export { GET, POST } from "@backend/routes/api/<path>/handler";`. Route segment config such as `export const runtime = …` must go in `route.ts`, because Next reads it from that file.
- New migrations go in `backend/supabase/migrations`; run `./backend/scripts/build-setup-sql.sh` afterwards.

## Design skill (Impeccable)

`.claude/skills/impeccable` is the [Impeccable](https://impeccable.style) design skill for Claude Code (Apache-2.0, copied from the upstream repo). In Claude Code, type `/impeccable` for the menu, or `/impeccable critique <page>`, `/impeccable audit`, `/impeccable polish <page>`. It reads [PRODUCT.md](PRODUCT.md) for product context, so keep that file current.

- The engine binary is downloaded on first use from the project's GitHub releases and checked against `.claude/skills/impeccable/scripts/engine-checksums.txt`. Run the slop detector by hand with `.claude/skills/impeccable/scripts/impeccable detect frontend/`.
- The automatic design hook (checks every UI edit) is off by default. Each developer can turn it on with `/impeccable hooks on`; it is written to the gitignored `.claude/settings.local.json`.
- Impeccable sends anonymous usage data to impeccable.style unless you run `.claude/skills/impeccable/scripts/impeccable telemetry off`.
- To update: copy `.claude/skills/impeccable` and `.claude/agents/impeccable-*.md` from a newer upstream release over these files.

## Honesty rules this codebase follows
No simulated payments, notifications, verification or AI results presented as real (mock mode labels every simulated thing as mock or demo). Demo data is labelled as demo. Integrations without credentials show a "not configured" state.
