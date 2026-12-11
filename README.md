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
| `mock` (default) | demo listings in `src/driver/services/mock`, saved in localStorage | mock email/password, mock Google | simulated provider, labelled "Mock payment" |
| `shared` | shared backend at `NEXT_PUBLIC_API_BASE_URL` | Supabase (email/password, Google) | Razorpay Checkout; the server creates and verifies orders |

UI code only imports `@/driver/services`; each service has a mock and a shared adapter with the same interface (`authService`, `parkingService`, `availabilityService`, `bookingService`, `paymentService`, `vehicleService`, `notificationService`, `reviewService`, `placesService`). The driver app has no map: spaces show as photos, and public lots as street photos taken at each lot (see `npm run data:seed-lots`). Without a Google Maps key, place search uses Photon (OpenStreetMap) with an offline Bengaluru list as the fallback.

## Try the owner demo

The [ParkFee Owner workspace](./apps/parkfee-owner/README.md) runs as a separate app from this repository. It includes a local demo and a shared API integration contract.

Run both in mock mode and they are linked: start this app with `npm run dev` (port 3000) and the owner app with `npm run dev -- --port 3001` in `apps/parkfee-owner`. The owner's live spaces (photos, prices, hours, rules) then show up in driver search, and drivers' requests, bookings, reviews and messages show up in the owner app, where the owner approves, checks drivers in and cancels. How it works, the settings and its limits: [docs/owner-link.md](docs/owner-link.md). Every space and public lot also has a Google Maps directions link (no key needed): to the approximate area before booking, to the exact spot once a booking is confirmed.

## Stack
Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Radix primitives · Framer Motion · Lucide · React Hook Form · Zod · sonner · Supabase (Postgres + PostGIS, Auth, Storage, Realtime, RLS) · Vitest · Playwright. Planned: Google Maps, Razorpay, Gemini, Resend, Web Push, Vercel.

## Run locally

1. **Install**: Node 20+ then `npm install`.
2. **Create a Supabase project** at supabase.com (free tier is fine). From Project Settings → API copy the URL, the `anon` key and the `service_role` key.
3. **Environment**: `cp .env.example .env.local` and fill in the three Supabase values. Everything else is optional for Phase 1.
4. **Apply the database migrations**, either:
   - Supabase CLI: `npx supabase link --project-ref <ref>` then `npx supabase db push`, or
   - Dashboard (simplest): open SQL Editor, paste all of `supabase/setup/dev-reset-and-setup.sql` and run it once. It wipes the `public` schema first, so only use it on a project with no real data. It runs as one transaction and can be re-run safely. Rebuild it after changing migrations with `./scripts/build-setup-sql.sh`.
   - Optional demo listings: run `supabase/seed.sql` the same way.
5. **Auth settings** (Supabase → Authentication):
   - URL Configuration: Site URL `http://localhost:3000` (and your Vercel URL later); add `http://localhost:3000/auth/callback` and `https://<your-domain>/auth/callback` to Redirect URLs.
   - Email confirmations are on by default; leave them on.
6. `npm run dev` and open http://localhost:3000.
7. **Make yourself admin**: sign up, then run `supabase/scripts/grant-admin.sql` in the SQL editor with your email.

### Google sign-in
Google Cloud Console → APIs & Services → Credentials → OAuth client (Web). Authorised redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback`. Paste the client id/secret into Supabase → Authentication → Providers → Google. Then set `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true`.

### Phone OTP (optional)
Configure an SMS provider in Supabase → Authentication → Providers → Phone (Indian numbers need DLT-registered templates). Then set `NEXT_PUBLIC_PHONE_AUTH_ENABLED=true`.

## Tests

```bash
npm run test:unit        # unit + component tests (pricing, slots, search, rules, mock services lifecycle, auth screens)
npm run test:e2e         # Playwright: full driver flow, a 3-browser rush-hour test and the admin space, phone (Pixel 7) and desktop, mock mode
npm test                 # everything vitest finds, including the database tests below
npm run test:db          # database tests: needs a local Postgres 15+ with PostGIS
```

`test:e2e` starts `next dev` on port 3100 in mock mode (or reuses one already running). It uses the Chromium that Playwright finds; run `npx playwright install chromium` once if you have none.

`test:db` recreates a throwaway database `parkfee_test`, loads a small Supabase stand-in (`supabase/tests/supabase_shim.sql`: roles, `auth.uid()`, storage tables) and every migration, then checks RLS, role security, listing verification gating, address privacy, overlap prevention under concurrency, buffers, hold expiry, the booking state machine, review rules, the rush-hour line (simultaneous holds and joins) and the admin functions (role checks, suspensions, refunds, disputes). Configure with `PSQL_ADMIN` (default `psql -U postgres -h localhost`) and `TEST_DATABASE_URL`.

## Deploy (Vercel)
Import the repo in Vercel, add the variables from `.env.example`, deploy, then add the production URL to Supabase's Site URL and Redirect URLs. Cron jobs and webhooks are documented in the phase that adds them.

## Project layout
```
src/app/(marketing)   landing + legal pages ("/" shows the driver home when signed in)
src/app/(account)     driver sign in, register, forgot/reset password, onboarding
src/app/(driver)      driver app: explore, parking/[id], availability, checkout, bookings, vehicles, saved, profile…
src/app/(app)         host screens and the full listing review page (shared backend only)
src/app/(admin)       admin space: overview, listings, disputes, money, users, live
src/admin             admin types, rules (lib), mock and shared adapters
src/driver            driver types, config, pure helpers (lib), services (mock + shared adapters), hooks
src/components/driver driver UI kit, shell, screens
src/app/api           REST endpoints (Zod-validated)
src/lib               env, Supabase clients, auth helpers, validation
supabase/migrations   versioned SQL schema, RLS, storage policies
tests/                unit + database tests
docs/PLAN.md          architecture and phase plan
```

## Design skill (Impeccable)

`.claude/skills/impeccable` is the [Impeccable](https://impeccable.style) design skill for Claude Code (Apache-2.0, copied from the upstream repo). In Claude Code, type `/impeccable` for the menu, or `/impeccable critique <page>`, `/impeccable audit`, `/impeccable polish <page>`. It reads [PRODUCT.md](PRODUCT.md) for product context, so keep that file current.

- The engine binary is downloaded on first use from the project's GitHub releases and checked against `.claude/skills/impeccable/scripts/engine-checksums.txt`. Run the slop detector by hand with `.claude/skills/impeccable/scripts/impeccable detect src/`.
- The automatic design hook (checks every UI edit) is off by default. Each developer can turn it on with `/impeccable hooks on`; it is written to the gitignored `.claude/settings.local.json`.
- Impeccable sends anonymous usage data to impeccable.style unless you run `.claude/skills/impeccable/scripts/impeccable telemetry off`.
- To update: copy `.claude/skills/impeccable` and `.claude/agents/impeccable-*.md` from a newer upstream release over these files.

## Honesty rules this codebase follows
No simulated payments, notifications, verification or AI results presented as real (mock mode labels every simulated thing as mock or demo). Demo data is labelled as demo. Integrations without credentials show a "not configured" state.
