/**
 * authService: email + password, Google sign-in, persistent sessions, logout
 * and password reset.
 * - mock:   accounts live in the browser (labelled "mock sign-in"); a cookie
 *           lets the route proxy gate pages. Demo login: driver@parkfee.dev / ParkFee2026.
 *           Google is the real Google popup (Firebase, NEXT_PUBLIC_FIREBASE_*),
 *           which signs in to the browser account with that Google email.
 * - shared: the shared Supabase Auth project (no separate auth database). The
 *           session persists in Supabase's cookies; the driver profile comes
 *           from the shared backend's GET /me. Roles are checked by the backend
 *           and RLS, never by trusting a value in the browser.
 *           Google: through Firebase Authentication when NEXT_PUBLIC_FIREBASE_*
 *           is set (POST /api/auth/firebase turns the Firebase sign-in into a
 *           Supabase session for the same email), else Supabase's own Google
 *           provider (redirect to /auth/callback).
 */
import { APP_MODE, MOCK_SESSION_COOKIE } from "@shared/driver/config";
import type { Session, User } from "@shared/driver/types";
import { features } from "@shared/lib/env";
import { firebaseGoogleEnabled, GOOGLE_NOT_SET_UP, googleSignIn } from "@/lib/firebase-google";
import { ServiceError } from "./errors";
import { request, setTokenProvider } from "./http";
import { latency, load, mutate, suspensionOf, uuid } from "./mock/store";

export interface SignUpInput { full_name: string; email: string; password: string }
export interface OnboardingInput { full_name: string; phone: string; accepted_terms: true }

export interface AuthService {
  getSession(): Promise<Session | null>;
  signIn(email: string, password: string): Promise<Session>;
  signUp(input: SignUpInput): Promise<{ session: Session | null; needsEmailConfirmation: boolean }>;
  /**
   * Google sign-in. Resolves with the session when the person is signed in on
   * this page (mock, Firebase popup), or null when the browser is leaving for
   * Google (Supabase's redirect flow). Rejects with GoogleCancelled if they closed the popup.
   */
  signInWithGoogle(next?: string): Promise<Session | null>;
  sendPasswordReset(email: string): Promise<{ mockResetUrl?: string }>;
  updatePassword(password: string): Promise<void>;
  completeOnboarding(input: OnboardingInput): Promise<User>;
  updateProfile(input: Partial<Pick<User, "full_name" | "phone">>): Promise<User>;
  signOut(): Promise<void>;
  onChange(cb: (s: Session | null) => void): () => void;
}

const listeners = new Set<(s: Session | null) => void>();
const emit = (s: Session | null) => listeners.forEach((l) => l(s));
const onChange = (cb: (s: Session | null) => void) => {
  listeners.add(cb);
  return () => void listeners.delete(cb);
};

/* ----------------------------- mock adapter ----------------------------- */

function setMockCookie(on: boolean) {
  if (typeof document === "undefined") return;
  document.cookie = on
    ? `${MOCK_SESSION_COOKIE}=1; Path=/; Max-Age=${60 * 60 * 24 * 30}; SameSite=Lax`
    : `${MOCK_SESSION_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
}

function mockSession(user: User): Session {
  return { user, access_token: null, expires_at: null, provider: "mock" };
}

const norm = (e: string) => e.trim().toLowerCase();

export const mockAuth: AuthService = {
  async getSession() {
    const s = load();
    let acc = s.accounts.find((a) => a.user.id === s.sessionUserId);
    // Suspended from the admin space: signed out on the next check.
    if (acc && suspensionOf(s, acc.user.id)) {
      mutate((st) => void (st.sessionUserId = null));
      acc = undefined;
    }
    setMockCookie(Boolean(acc));
    return acc ? mockSession(acc.user) : null;
  },
  async signIn(email, password) {
    await latency(450);
    const acc = load().accounts.find((a) => a.user.email === norm(email));
    if (!acc || acc.password !== password) throw new ServiceError("Email or password is incorrect.", "unauthenticated", 401);
    if (suspensionOf(load(), acc.user.id)) throw new ServiceError("This account is suspended. Contact ParkFee support to appeal.", "forbidden", 403);
    mutate((s) => void (s.sessionUserId = acc.user.id));
    setMockCookie(true);
    const session = mockSession(acc.user);
    emit(session);
    return session;
  },
  async signUp({ full_name, email, password }) {
    await latency(500);
    if (load().accounts.some((a) => a.user.email === norm(email))) throw new ServiceError("An account with this email already exists. Try signing in.", "conflict", 409);
    const user: User = { id: uuid(), email: norm(email), full_name: full_name.trim(), phone: null, avatar_url: null, onboarded_at: null, created_at: new Date().toISOString() };
    mutate((s) => {
      s.accounts.push({ user, password });
      s.sessionUserId = user.id;
      s.notifications.push({ id: uuid(), user_id: user.id, kind: "system", title: "Welcome to ParkFee", body: "Mock mode: bookings here are simulated. You pay owners in cash when you arrive.", href: null, read_at: null, created_at: user.created_at });
    });
    setMockCookie(true);
    const session = mockSession(user);
    emit(session);
    return { session, needsEmailConfirmation: false };
  },
  async signInWithGoogle() {
    // The real Google popup (Firebase), then the demo account for that Google
    // email in this browser: found by email, or created on the first sign-in.
    if (!firebaseGoogleEnabled) throw new ServiceError(GOOGLE_NOT_SET_UP, "unavailable", 503);
    // googleSignIn() must run before any other await: browsers block popups opened later.
    const google = await googleSignIn();
    const email = norm(google.email);
    const found = load().accounts.find((a) => a.user.email === email);
    if (found && suspensionOf(load(), found.user.id)) throw new ServiceError("This account is suspended. Contact ParkFee support to appeal.", "forbidden", 403);
    const user = mutate((s) => {
      let acc = s.accounts.find((a) => a.user.email === email);
      if (!acc) {
        const created_at = new Date().toISOString();
        // No password to type: Google is the way in (Forgot password can add one).
        acc = { user: { id: uuid(), email, full_name: google.name?.trim() || null, phone: null, avatar_url: google.photoUrl, onboarded_at: null, created_at }, password: `google:${uuid()}${uuid()}` };
        s.accounts.push(acc);
        s.notifications.push({ id: uuid(), user_id: acc.user.id, kind: "system", title: "Welcome to ParkFee", body: "Mock mode: bookings here are simulated. You pay owners in cash when you arrive.", href: null, read_at: null, created_at });
      } else {
        acc.user = { ...acc.user, full_name: acc.user.full_name ?? (google.name?.trim() || null), avatar_url: acc.user.avatar_url ?? google.photoUrl };
      }
      s.sessionUserId = acc.user.id;
      return acc.user;
    });
    setMockCookie(true);
    const session = mockSession(user);
    emit(session);
    return session;
  },
  async sendPasswordReset(email) {
    await latency(400);
    // Same answer whether or not the account exists, like the real service.
    return { mockResetUrl: `/reset-password?mock=${encodeURIComponent(norm(email))}` };
  },
  async updatePassword(password) {
    await latency(300);
    mutate((s) => {
      const acc = s.accounts.find((a) => a.user.id === s.sessionUserId);
      if (!acc) throw new ServiceError("Your reset link has expired. Request a new one.", "unauthenticated", 401);
      acc.password = password;
    });
  },
  async completeOnboarding({ full_name, phone }) {
    await latency(400);
    return mutate((s) => {
      const acc = s.accounts.find((a) => a.user.id === s.sessionUserId);
      if (!acc) throw new ServiceError("Please sign in again.", "unauthenticated", 401);
      acc.user = { ...acc.user, full_name, phone, onboarded_at: new Date().toISOString() };
      emit(mockSession(acc.user));
      return acc.user;
    });
  },
  async updateProfile(input) {
    await latency(300);
    return mutate((s) => {
      const acc = s.accounts.find((a) => a.user.id === s.sessionUserId);
      if (!acc) throw new ServiceError("Please sign in again.", "unauthenticated", 401);
      acc.user = { ...acc.user, ...input };
      emit(mockSession(acc.user));
      return acc.user;
    });
  },
  async signOut() {
    mutate((s) => void (s.sessionUserId = null));
    setMockCookie(false);
    emit(null);
  },
  onChange,
};

/** Mock reset links sign the account in for the password change (simulates the emailed link). */
export function mockOpenResetLink(email: string) {
  const acc = load().accounts.find((a) => a.user.email === norm(email));
  if (!acc) return false;
  mutate((s) => void (s.sessionUserId = acc.user.id));
  setMockCookie(true);
  return true;
}

/* ---------------------------- shared adapter ---------------------------- */

interface MeResponse {
  profile: { id: string; email: string | null; full_name: string | null; phone: string | null; avatar_url: string | null; driver_onboarded_at: string | null; created_at: string };
  roles: string[];
}

async function supabase() {
  const { getBrowserClient } = await import("@/lib/supabase/client");
  return getBrowserClient();
}

const ROLES = ["driver", "host", "admin"] as const;

function toUser(p: MeResponse["profile"], email: string | null, roles?: string[]): User {
  return { id: p.id, email: p.email ?? email ?? "", full_name: p.full_name, phone: p.phone, avatar_url: p.avatar_url, onboarded_at: p.driver_onboarded_at, created_at: p.created_at, roles: roles?.filter((r): r is (typeof ROLES)[number] => (ROLES as readonly string[]).includes(r)) };
}

async function sharedSession(): Promise<Session | null> {
  const sb = await supabase();
  const { data } = await sb.auth.getSession();
  if (!data.session) return null;
  const me = await request<MeResponse>("/me");
  return { user: toUser(me.profile, data.session.user.email ?? null, me.roles), access_token: data.session.access_token, expires_at: data.session.expires_at ? new Date(data.session.expires_at * 1000).toISOString() : null, provider: "supabase" };
}

const siteUrl = () => (typeof window === "undefined" ? "" : window.location.origin);

export const sharedAuth: AuthService = {
  getSession: sharedSession,
  async signIn(email, password) {
    const sb = await supabase();
    const { error } = await sb.auth.signInWithPassword({ email: norm(email), password });
    if (error) throw new ServiceError(error.message === "Invalid login credentials" ? "Email or password is incorrect." : error.message, "unauthenticated", 401);
    const s = await sharedSession();
    if (!s) throw new ServiceError("Signed in, but the profile could not be loaded.", "unknown", 500);
    emit(s);
    return s;
  },
  async signUp({ full_name, email, password }) {
    const sb = await supabase();
    // The backend assigns the "driver" role; signup metadata never grants roles.
    // The confirmation link comes back through /auth/confirm, which works with
    // Supabase's default email template (?code=) and with the token_hash
    // template in docs/authentication.md (any device).
    const { data, error } = await sb.auth.signUp({ email: norm(email), password, options: { data: { full_name }, emailRedirectTo: `${siteUrl()}/auth/confirm?next=/onboarding` } });
    if (error) throw new ServiceError(error.message, error.status === 422 ? "conflict" : "validation", error.status ?? 400);
    if (!data.session) return { session: null, needsEmailConfirmation: true };
    const s = await sharedSession();
    emit(s);
    return { session: s, needsEmailConfirmation: false };
  },
  async signInWithGoogle(next = "/") {
    if (firebaseGoogleEnabled) {
      // googleSignIn() must run before any other await: it opens the popup, and browsers block popups opened later.
      const { idToken } = await googleSignIn();
      // Always this app's own route (not NEXT_PUBLIC_API_BASE_URL): it sets this site's session cookie.
      let res: Response;
      try {
        res = await fetch("/api/auth/firebase", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken }), credentials: "same-origin" });
      } catch {
        throw new ServiceError("You seem to be offline. Check your connection and try again.", "network", 0);
      }
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        throw new ServiceError(json?.error?.message ?? "Google sign-in didn't work. Try again.", res.status === 403 ? "forbidden" : res.status === 401 ? "unauthenticated" : "unavailable", res.status);
      }
      const s = await sharedSession();
      if (!s) throw new ServiceError("Signed in, but the profile could not be loaded.", "unknown", 500);
      emit(s);
      return s;
    }
    if (!features.googleAuth) throw new ServiceError(GOOGLE_NOT_SET_UP, "unavailable", 503);
    const sb = await supabase();
    const { error } = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${siteUrl()}/auth/callback?next=${encodeURIComponent(next)}` } });
    if (error) throw new ServiceError(error.message, "unknown");
    return null;
  },
  async sendPasswordReset(email) {
    const sb = await supabase();
    const { error } = await sb.auth.resetPasswordForEmail(norm(email), { redirectTo: `${siteUrl()}/auth/confirm?next=/reset-password` });
    if (error && error.status !== 429) throw new ServiceError(error.message, "unknown");
    if (error?.status === 429) throw new ServiceError("Too many requests. Wait a minute and try again.", "unavailable", 429);
    return {};
  },
  async updatePassword(password) {
    const sb = await supabase();
    const { error } = await sb.auth.updateUser({ password });
    if (error) throw new ServiceError(error.message, "validation");
  },
  async completeOnboarding(input) {
    await request("/onboarding", { method: "POST", body: { full_name: input.full_name, phone: input.phone, accept_terms: input.accepted_terms } });
    const s = await sharedSession();
    if (!s) throw new ServiceError("Please sign in again.", "unauthenticated", 401);
    emit(s);
    return s.user;
  },
  async updateProfile(input) {
    const me = await request<{ profile: MeResponse["profile"] }>("/me", { method: "PATCH", body: input });
    const user = toUser(me.profile, null);
    const s = await sharedSession();
    emit(s);
    return user;
  },
  async signOut() {
    const sb = await supabase();
    await sb.auth.signOut();
    emit(null);
  },
  onChange,
};

export const authService: AuthService = APP_MODE === "shared" ? sharedAuth : mockAuth;

if (APP_MODE === "shared") {
  setTokenProvider(async () => {
    try {
      const sb = await supabase();
      return (await sb.auth.getSession()).data.session?.access_token ?? null;
    } catch {
      return null;
    }
  });
}
