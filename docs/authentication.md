# Authentication

One ParkFee account works everywhere: the driver app (this Next.js app, with Host mode and the admin space) and the owner app in `apps/parkfee-owner`. People sign in with **Google (through Firebase Authentication)** or with **email and password**. Mock mode keeps its in-browser demo accounts and needs none of this.

## How it fits together

```
Browser                         ParkFee server                        Supabase
───────                         ──────────────                        ────────
"Continue with Google"
  └─ Firebase popup (Google) ─► POST /api/auth/firebase { idToken }
                                  1. check the Firebase ID token
                                     (Google's certificates, project id,
                                      Google provider, verified email)
                                  2. find or create the ParkFee account ─► auth.admin (service role)
                                     with that email
                                  3. one-time sign-in for that account ──► verifyOtp → session
  ◄── driver app: session cookie / owner app: access + refresh token
Email + password ──────────────────────────────────────────────────────► signInWithPassword
```

- **Firebase only proves who someone is.** Supabase stays the account system: `profiles`, roles in `user_roles`, row-level security, sessions, admin suspensions. Nothing else in the app had to change, and the database has no Firebase ids.
- **Accounts are matched by verified email.** Someone who signed up with email and password and later uses Google with the same address lands in the same account, the same way Supabase links identities itself. If that account never confirmed its email, its password is replaced with a random one first, so a person who registered someone else's address can't keep a way in. The real owner can set a password again with "Forgot password".
- **Firebase keeps no session of its own.** The SDK runs with in-memory persistence and signs out right after the exchange. Signing out of ParkFee signs you out.
- **Roles never come from the browser.** A new account gets `driver` from the signup trigger (`handle_new_user`). `host` is self-service: "Become a host" in the driver app, or the first sign-in to the owner app (`POST /api/owner/session`). `admin` is only granted with `backend/supabase/scripts/grant-admin.sql`.

Code: `backend/lib/auth/firebase-token.ts` (token check, using `jose`; no Firebase service account), `backend/lib/auth/google-bridge.ts` (account match and one-time sign-in), `backend/routes/api/auth/firebase/handler.ts` (the endpoint), `frontend/lib/firebase-google.ts` and `apps/parkfee-owner/lib/owner/firebase.ts` (the popup).

## Where access is checked

| Layer | What it checks |
| --- | --- |
| `frontend/proxy.ts` | Signed in, for `/bookings`, `/checkout`, `/vehicles`, `/profile`, `/settings`, `/host`, `/admin` and the other app pages. Refreshes the session cookie. |
| Server pages | `requireOnboarded()` (driver onboarding done), `requireHost()` (host role, else `/host/start`), `requireAdmin()` in `backend/lib/auth`. |
| API routes | `apiAuth()` takes the session cookie **or** `Authorization: Bearer <Supabase access token>`. `adminApi()` adds the admin role; `ownerContext()` adds the `hosts` row and only accepts bearer tokens from allowed owner-app origins. |
| Database | RLS and the `is_admin()` / `has_role()` checks in the SQL functions, whatever the API does. |

Email links (sign-up confirmation, password reset) and Supabase's own OAuth come back through `/auth/confirm` and `/auth/callback` (`backend/lib/auth/email-link.ts`). They take either `?code=` (Supabase's default templates, same browser only) or `?token_hash=&type=` (the template below, any device), send a driver who hasn't finished onboarding to `/onboarding` first, and show a plain reason on `/login?error=` when a link has expired or was opened in another browser.

## Set it up by hand

### 1. Firebase (Google sign-in)

1. [Firebase console](https://console.firebase.google.com) → **Add project** (Google Analytics isn't needed).
2. **Build → Authentication → Get started → Sign-in method → Google → Enable**, pick a support email, **Save**.
3. **Authentication → Settings → Authorized domains**: `localhost` is there already. Add the deployed driver app's domain (for example `parkfee.vercel.app`) and the owner app's domain.
4. **Project settings (gear) → General → Your apps → Add app → Web (`</>`)**. No Firebase Hosting needed. Copy four values from the `firebaseConfig` it shows: `apiKey`, `authDomain`, `projectId`, `appId`.

Firebase's `apiKey` only names the project and is meant to be public. No service account or private key is needed: the server checks tokens against Google's published certificates with just the project id.

### 2. Environment

Driver app, `frontend/.env.local` (and Vercel):

```bash
NEXT_PUBLIC_APP_MODE=shared
NEXT_PUBLIC_FIREBASE_API_KEY=AIza...
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=your-project
NEXT_PUBLIC_FIREBASE_APP_ID=1:1234567890:web:abc123
# Needed for Google sign-in (finding/creating the account). Already needed for payments and admin.
SUPABASE_SERVICE_ROLE_KEY=...
# The deployed owner app's address (localhost on any port is always allowed).
OWNER_APP_ORIGINS=https://owner.your-domain.com
# Leave off: Google goes through Firebase. Only set true to use Supabase's own Google provider instead.
NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=false
```

Owner app, `apps/parkfee-owner/.env.local`:

```bash
NEXT_PUBLIC_APP_MODE=shared
NEXT_PUBLIC_API_BASE_URL=http://localhost:3000/api   # the driver app's /api
NEXT_PUBLIC_SUPABASE_URL=...                          # same Supabase project
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
NEXT_PUBLIC_FIREBASE_API_KEY=...                      # same four Firebase values
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=...
NEXT_PUBLIC_FIREBASE_PROJECT_ID=...
NEXT_PUBLIC_FIREBASE_APP_ID=...
```

The "Continue with Google" button only shows once the four Firebase values are set (and always in mock mode, where it signs in the demo account).

### 3. Supabase (Authentication settings)

- **URL Configuration**: Site URL = the driver app (`http://localhost:3000`, later your Vercel URL). Redirect URLs: `http://localhost:3000/**`, `https://<your-domain>/**`, and for the owner app `http://localhost:3001/**` and its deployed address.
- **Emails → Confirm signup**: replace the link so it works on any device and sends owner-app sign-ups back to the owner app:

  ```html
  <h2>Confirm your email</h2>
  <p><a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next={{ .RedirectTo }}">Confirm your email</a></p>
  ```

  `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next=/onboarding` also works if only the driver app matters. Leave the other templates as they are: password reset links work with the default template (open them in the same browser).
- **Sign In / Providers → Email**: keep "Confirm email" on. Password: minimum length 10, "digits, lowercase and uppercase letters" (the rule the sign-up forms show).
- The Supabase **Google** provider is not needed with Firebase.

### 4. Try it

1. `npm run dev` (driver app on :3000) and, for the owner app, `npm run dev -- --port 3001` in `apps/parkfee-owner`.
2. Driver app → **Sign in → Continue with Google**: a new account goes to onboarding (name, mobile number, terms), then adding a vehicle.
3. Owner app → **Continue with Google** with the same Google account: same ParkFee account, hosting is turned on, and the owner app calls `/api/owner/*` with that session.
4. Make yourself admin with `backend/supabase/scripts/grant-admin.sql`; admins land on `/admin` after signing in.

## Limits

- The owner app signs in against the real backend, but its workspace (`GET /api/owner/workspace` and the listing, settings and notification endpoints in `OWNER_API.md`) isn't built yet. After sign-in it says so; manage spaces in Host mode of the driver app for now. Booking answers, transactions and payouts under `/api/owner` work.
- Sign-in by phone number (OTP) isn't built. Supabase's phone provider or Firebase phone auth would both need an SMS provider and, for Indian numbers, DLT-registered templates.
- The sign-in rate limit is per server instance (in memory), like the rest of the API.

## Tests

`backend/tests/unit/auth/`: the Firebase token checks (signature, project, issuer, expiry, provider, verified email), the account match (new account, existing account, unconfirmed account, suspended account), the endpoint (cookie for this app, tokens with CORS for the owner app, other origins refused, rate limit) and where email links send people (owner-app return, open-redirect refusal).
