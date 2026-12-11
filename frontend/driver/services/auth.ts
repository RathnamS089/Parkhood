/**
 * authService: email + password, Google sign-in, persistent sessions, logout
 * and password reset.
 * - mock:   accounts live in the browser (labelled "mock sign-in"); a cookie
 *           lets the route proxy gate pages. Demo login: driver@parkfee.dev / ParkFee2026
 * - shared: the shared Supabase Auth project (no separate auth database). The
 *           session persists in Supabase's cookies; the driver profile comes
 *           from the shared backend's GET /me. Roles are checked by the backend
 *           and RLS, never by trusting a value in the browser.
 */
import { APP_MODE, MOCK_SESSION_COOKIE } from "@shared/driver/config";
import type { Session, User } from "@shared/driver/types";
import { ServiceError } from "./errors";
import { request, setTokenProvider } from "./http";
import { latency, load, mutate, suspensionOf, uuid } from "./mock/store";

export interface SignUpInput { full_name: string; email: string; password: string }
export interface OnboardingInput { full_name: string; phone: string; accepted_terms: true }

export interface AuthService {
  getSession(): Promise<Session | null>;
  signIn(email: string, password: string): Promise<Session>;
  signUp(input: SignUpInput): Promise<{ session: Session | null; needsEmailConfirmation: boolean }>;
  signInWithGoogle(next?: string): Promise<void>;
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
      s.notifications.push({ id: uuid(), user_id: user.id, kind: "system", title: "Welcome to ParkFee", body: "Mock mode: bookings and payments here are simulated.", href: null, read_at: null, created_at: user.created_at });
    });
    setMockCookie(true);
    const session = mockSession(user);
    emit(session);
    return { session, needsEmailConfirmation: false };
  },
  async signInWithGoogle(next = "/") {
    // Mock Google: signs in the demo account. Clearly labelled in the UI.
    await this.signIn("driver@parkfee.dev", load().accounts.find((a) => a.user.email === "driver@parkfee.dev")?.password ?? "");
    if (typeof window !== "undefined") window.location.assign(next);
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
    const { data, error } = await sb.auth.signUp({ email: norm(email), password, options: { data: { full_name }, emailRedirectTo: `${siteUrl()}/auth/confirm?next=/onboarding` } });
    if (error) throw new ServiceError(error.message, error.status === 422 ? "conflict" : "validation", error.status ?? 400);
    if (!data.session) return { session: null, needsEmailConfirmation: true };
    const s = await sharedSession();
    emit(s);
    return { session: s, needsEmailConfirmation: false };
  },
  async signInWithGoogle(next = "/") {
    const sb = await supabase();
    const { error } = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${siteUrl()}/auth/callback?next=${encodeURIComponent(next)}` } });
    if (error) throw new ServiceError(error.message, "unknown");
  },
  async sendPasswordReset(email) {
    const sb = await supabase();
    const { error } = await sb.auth.resetPasswordForEmail(norm(email), { redirectTo: `${siteUrl()}/auth/callback?next=/reset-password` });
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
