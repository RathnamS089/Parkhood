# ParkFee

Peer-to-peer parking marketplace for Bengaluru. Homeowners rent out unused parking by the hour, day, week or month; drivers find, book and access it, and pay the owner in cash when they arrive.

Architecture, data model, build phases and status: **[docs/PLAN.md](docs/PLAN.md)**.

> Status: the driver app (search → book → check in and pay cash → extend → check out → review) runs end to end in **mock mode** with no keys. Shared-backend mode needs the booking endpoints in [docs/driver-api-contract.md](docs/driver-api-contract.md). Hosting screens need Supabase.

## Try the driver app in 2 minutes (no keys)

```bash
npm install
npm run dev            # NEXT_PUBLIC_APP_MODE defaults to mock
```

Open http://localhost:3000, tap **Sign in** and use the demo account **driver@parkfee.dev / ParkFee2026** (or create your own; mock accounts live in your browser). Search a place such as "Jayanagar Metro", pick a space, choose a time on the timeline and confirm the booking. Nothing is paid in the app: the price is paid to the owner **in cash on arrival**, the owner gets a "driver arrived, collect the cash" notification when you check in and marks it received ([docs/cash-payments.md](docs/cash-payments.md)). Everything in mock mode is labelled: no money moves, addresses are demo addresses, and Settings → "Reset mock data" starts over. The app installs as a PWA from the browser menu.

### Rush hour (the booking line)

Busy spaces get a waiting line, like a ticketing site's waiting room: a few drivers choose at a time (10 by default, each with a 3-minute turn), everyone else sees their place in line and an ETA, and a time someone books shows as "Booked" on everyone else's timeline within a second. Open the same instant-book space in two browsers, confirm a booking in one and watch the other's timeline; confirming the same time in the second browser is refused.

### Admin space (operations team)

`/admin` is the third role, next to driver and host. On the sign-in page in mock mode, press **sign in as admin** (or use **admin@parkfee.dev / ParkFee2026**). It has six pages: an overview, listing approval (approve and publish, or send back with a note), disputes (including hosts' "cash not received" reports), the cash hosts collected, users (suspend and lift), and a read-only live view of waiting requests, people parked, arrivals and the booking lines. In mock mode the other drivers, hosts, waiting listings and cash history are invented and labelled "Demo data". What you do still reaches the demo driver in the same browser: a dispute's outcome shows up in their notifications, a suspension stops their sign-in, and a suspended host's spaces leave search. In shared mode the pages read `/api/admin/*`, which calls the `admin_*` SQL functions in `000012_admin.sql` with the admin's own session (each one checks the admin role and writes `audit_logs`). Suspending also bans the Supabase sign-in.

### Driver app modes

| `NEXT_PUBLIC_APP_MODE` | Data | Auth | Money |
|---|---|---|---|
| `mock` (default) | demo listings in `shared/mock`, bookings saved in localStorage by `frontend/driver/services/mock` | demo email/password accounts in the browser; real Google sign-in (Firebase) into a browser account for that email | cash on arrival; "Simulate owner: cash received (mock)" stands in for the owner on demo spaces |
| `shared` | shared backend at `NEXT_PUBLIC_API_BASE_URL` | Supabase (email/password), Google through Firebase | cash on arrival; the owner marks it received in Host mode |

UI code only imports `@/driver/services`; each service has a mock and a shared adapter with the same interface (`authService`, `parkingService`, `availabilityService`, `bookingService`, `vehicleService`, `notificationService`, `reviewService`, `placesService`). The driver app has no map: spaces show as photos, and public lots as street photos taken at each lot (see `npm run data:seed-lots`). Without a Google Maps key, place search uses Photon (OpenStreetMap) with an offline Bengaluru list as the fallback.

## Driving and hosting: one app

Drivers and hosts use the same app, account and login. The **Driver / Host** switch in the top bar (on phones: Profile → **Switch to hosting**) moves between the two. Host mode lives at `/host`: a dashboard, the schedule, your parking spaces (a step-by-step listing form with a map pin and photos), booking details with check-in by code or QR and **Cash received** / **Not received**, a cash ledger (Earnings), notifications, host profile and settings. An account that doesn't host yet sees a **Start hosting** step there first.

In mock mode the demo account (`driver@parkfee.dev`) already hosts two sample spaces; any other account starts hosting from an empty workspace. Live spaces show up in driver search, and drivers' requests, bookings, reviews and messages show up in Host mode, where the host accepts, checks drivers in, marks their cash received and cancels, also between two browsers or devices on the same dev server. How that works and its limits: [docs/owner-link.md](docs/owner-link.md). Every space and public lot also has a Google Maps directions link (no key needed): to the approximate area before booking, to the exact spot once a booking is confirmed.

## Stack
Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Radix primitives · Framer Motion · Lucide · React Hook Form · Zod · sonner · Supabase (Postgres + PostGIS, Auth, Storage, Realtime, RLS) · Vitest · Playwright. Planned: Google Maps, Gemini, Resend, Web Push, Vercel.

## Run locally

1. **Install**: Node 20+ then `npm install`.
2. **Create a Supabase project** at supabase.com (free tier is fine). From Project Settings → API copy the URL, the `anon` key and the `service_role` key.
3. **Environment**: `cp frontend/.env.example frontend/.env.local` and fill in the three Supabase values. Everything else is optional for Phase 1. Env files live in `frontend/` because that is where the Next.js app is; a leftover `.env.local` in the repo root is ignored (the dev server prints a warning).
4. **Apply the database migrations**, either:
   - Supabase CLI (the `supabase/` folder is inside `backend/`): `npx supabase link --workdir backend --project-ref <ref>` then `npx supabase db push --workdir backend`, or
   - Dashboard (simplest): open SQL Editor, paste all of `backend/supabase/setup/dev-reset-and-setup.sql` and run it once. It wipes the `public` schema first, so only use it on a project with no real data. It runs as one transaction and can be re-run safely. Rebuild it after changing migrations with `./backend/scripts/build-setup-sql.sh`.
   - Dashboard, one file at a time (keeps your data): run each file in `backend/supabase/migrations` in order, oldest first. A file can need the ones before it (000013 stops with a message naming what to run first). To see which ones a project already has, run `backend/supabase/scripts/migration-status.sql`; it lists every file with yes or no. 000008 onwards are safe to re-run, except 000014; if you re-run an older file, run every later one again after it, because later files replace some of its functions.
   - Optional demo listings: run `backend/supabase/seed.sql` the same way.
5. **Auth settings** (Supabase → Authentication), details in [docs/authentication.md](docs/authentication.md):
   - URL Configuration: Site URL `http://localhost:3000` (and your Vercel URL later); add `http://localhost:3000/**` and `https://<your-domain>/**` to Redirect URLs (that covers `/auth/confirm` and `/auth/callback`).
   - Emails → Confirm signup: link to `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next={{ .RedirectTo }}` so confirmation works on any device. The default template also works, in the same browser.
   - Email confirmations are on by default; leave them on.
6. `npm run dev` and open http://localhost:3000.
7. **Make yourself admin**: sign up, then run `backend/supabase/scripts/grant-admin.sql` in the SQL editor with your email.

### Google sign-in (Firebase)
Google sign-in goes through Firebase Authentication; the account, roles and session stay in Supabase. Create a Firebase project, turn on Google under Authentication → Sign-in method, add a Web app and copy its `apiKey`, `authDomain`, `projectId` and `appId` into `NEXT_PUBLIC_FIREBASE_*`. `SUPABASE_SERVICE_ROLE_KEY` must be set on the server. Step by step, with the authorized domains: [docs/authentication.md](docs/authentication.md).

Without Firebase you can still use Supabase's own Google provider: Google Cloud OAuth client with redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`, client id/secret in Supabase → Authentication → Providers → Google, then `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true`.

### Host mode on the real backend
Host mode (`/host`) reads and writes the same accounts and spaces through `/api/owner` ([docs/owner-api.md](docs/owner-api.md)). Run migration `000017_owner_workspace.sql` (it's in the one-paste setup SQL too) and set `ACCESS_TOKEN_SECRET` (`openssl rand -hex 32`) for check-in codes. There is nothing else to point anywhere: one app, one set of environment variables, one set of redirect URLs. Details: [docs/owner-workspace.md](docs/owner-workspace.md).

### Phone OTP (optional)
Configure an SMS provider in Supabase → Authentication → Providers → Phone (Indian numbers need DLT-registered templates). Then set `NEXT_PUBLIC_PHONE_AUTH_ENABLED=true`.

## Tests

```bash
npm run test:unit        # unit + component tests (pricing, slots, search, rules, mock services lifecycle, auth screens)
npm run test:e2e         # Playwright: full driver flow, Host mode, a 3-browser rush-hour test and the admin space, phone (Pixel 7) and desktop, mock mode
npm test                 # everything vitest finds, including the database tests below
npm run test:db          # database tests: needs a local Postgres 15+ with PostGIS
```

Tests live next to the code they cover: `frontend/tests` (unit, component, Playwright e2e), `backend/tests` (`db/` and server `unit/`), `shared/tests`. The configs (`vitest.config.ts`, `playwright.config.ts`, `eslint.config.mjs`) stay in the repo root and cover all three.

`test:e2e` starts the frontend's `next dev` on port 3100 in mock mode (or reuses one already running). It uses the Chromium that Playwright finds; run `npx playwright install chromium` once if you have none.

`test:db` recreates a throwaway database `parkfee_test`, loads a small Supabase stand-in (`backend/supabase/tests/supabase_shim.sql`: roles, `auth.uid()`, storage tables) and every migration, then checks RLS, role security, listing verification gating, address privacy, overlap prevention under concurrency, buffers, hold expiry, the booking state machine, review rules, the rush-hour line (simultaneous holds and joins), cash on arrival (check-in notice, cash received and not received) and the admin functions (role checks, suspensions, disputes). Configure with `PSQL_ADMIN` (default `psql -U postgres -h localhost`) and `TEST_DATABASE_URL`.

## Deploy (Vercel)
Import the repo in Vercel and set **Root Directory** to `frontend` (the Next.js app). The repo is an npm workspace, so Vercel installs from the repo root; keep "Include source files outside of the Root Directory in the Build Step" on (Project Settings → Build and Deployment → Root Directory), because the app compiles `../backend` and `../shared`. Add the variables from `frontend/.env.example`, deploy, then add the production URL to Supabase's Site URL and Redirect URLs. There are no payment keys, webhooks or cron jobs to set up.

## Project layout

The repo is split into three folders. There is still one Next.js app and one deploy: route handlers have to be registered inside Next's `app/` folder and the backend runs in the same server, so `backend/` is a separate folder with a lint-enforced boundary, not a separate service.

```
frontend/                the Next.js app (npm workspace "parkfee-frontend"); `npm run dev` runs it
  app/                   App Router pages and layouts
    (marketing)          landing + legal pages ("/" shows the driver home when signed in)
    (account)            driver sign in, register, forgot/reset password, onboarding
    (driver)             driver app: explore, parking/[id], availability, checkout, bookings, vehicles, saved, profile…
    (host)               Host mode at /host: one client workspace (components/host/workspace) on /api/owner
    (app)                the full listing review page for admins (shared backend only)
    (admin)              admin space: overview, listings, disputes, money, users, live
    api/**/route.ts      one line each: re-exports the handler from backend/routes/api/**
    auth/**/route.ts     same, for the Supabase auth callbacks
  components/            UI: driver kit, shell and screens, host workspace, admin, marketing
  driver/                driver hooks, UI helpers (lib), service layer with mock + shared adapters
  host/                  Host mode's services (mock + /api/owner), its demo data and the owner link client
  admin/                 admin service layer (mock + shared adapters)
  lib/                   cn() and the browser Supabase client
  content/               legal copy, vehicle catalog
  public/                static files, icons, 3D models, demo place views, service worker (sw.js)
  proxy.ts               refreshes the Supabase session and gates app routes
  scripts/               icon generator, vehicle model packer, MapLibre worker copy (runs before dev and build)
  tests/                 unit, component and Playwright e2e tests
backend/                 server-only code, compiled into the Next.js app
  routes/                route handler logic: routes/api/search/handler.ts serves /api/search
  lib/                   API helpers, auth guards, server env, rate limit, Supabase server/admin clients,
                         rush line engine, admin queries, listing data, AI assistant,
                         driver booking flow (bookings/), owner workspace (owner/), public lots source,
                         owner link store (mock mode)
  content/               osm-parking.json, the OpenStreetMap snapshot of Bengaluru's public lots
  supabase/              migrations, seed, one-paste setup SQL, grant-admin and migration-status scripts, test shim
  scripts/               build-setup-sql.sh, db-test-reset.sh, fetch-osm-parking.mjs, seed-public-lots.mjs
  tests/                 database tests (db/) and server unit tests (unit/)
shared/                  code both sides use: types (db, driver API, admin), app config and RULES,
                         time and labels, env, validation, pricing, plates, password, fit, places,
                         rush types, Google Maps links, public lot and Photon helpers, owner-link types,
                         host workspace rules and types (owner/), mock-mode demo spaces and hosted spaces (mock/)
docs/                    PLAN.md (architecture and phases), driver and owner API contracts, cash on arrival, auth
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
No simulated cash confirmations, notifications, verification or AI results presented as real (mock mode labels every simulated thing as mock or demo). Demo data is labelled as demo. Integrations without credentials show a "not configured" state.
