# ParkFee

Peer-to-peer parking marketplace for Bengaluru. Homeowners rent out unused parking by the hour, day, week or month; drivers find, book, pay for and access it.

Architecture, data model, build phases and status: **[docs/PLAN.md](docs/PLAN.md)**.

> Status: Phase 1 (foundation) is complete. Search, booking and payments land in Phases 2 to 4.

## Stack
Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Radix primitives · Framer Motion · Lucide · Zod · Supabase (Postgres + PostGIS, Auth, Storage, Realtime, RLS) · Vitest. Planned: Google Maps, Razorpay, Gemini, Resend, Web Push, Vercel.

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
npm test                 # unit tests
npm run test:db          # database tests: needs a local Postgres 15+ with PostGIS
```

`test:db` recreates a throwaway database `parkfee_test`, loads a small Supabase stand-in (`supabase/tests/supabase_shim.sql`: roles, `auth.uid()`, storage tables) and every migration, then checks RLS, role security, listing verification gating, address privacy, overlap prevention under concurrency, buffers, hold expiry, the booking state machine and review rules. Configure with `PSQL_ADMIN` (default `psql -U postgres -h localhost`) and `TEST_DATABASE_URL`.

## Deploy (Vercel)
Import the repo in Vercel, add the variables from `.env.example`, deploy, then add the production URL to Supabase's Site URL and Redirect URLs. Cron jobs and webhooks are documented in the phase that adds them.

## Project layout
```
src/app/(marketing)   landing + legal pages
src/app/(auth)        sign in, sign up, password reset
src/app/(app)         signed-in app (driver + host + admin)
src/app/api           REST endpoints (Zod-validated)
src/lib               env, Supabase clients, auth helpers, validation
supabase/migrations   versioned SQL schema, RLS, storage policies
tests/                unit + database tests
docs/PLAN.md          architecture and phase plan
```

## Honesty rules this codebase follows
No simulated payments, notifications, verification or AI results presented as real. Demo data is labelled as demo. Integrations without credentials show a "not configured" state.
