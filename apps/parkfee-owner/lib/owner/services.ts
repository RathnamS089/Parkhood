"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  assertListingChange, canAct, checkInWindow, displayPlate, formatTime, money, overlaps, refreshLedger, reserved, totalNet, validateAvailability, cancellationReasons,
  type Availability, type Booking, type BookingAction, type Listing, type ListingInput,
  type Owner, type Payout, type Photo, type Preferences, type Workspace,
} from "./domain.ts";
import { readCheckInQr, type CheckInCredential } from "./checkIn.ts";
import { newPasswordIssue } from "./password.ts";
import { createOwner, demoOtp, demoOwnerId, demoWorkspace, emptyWorkspace } from "./mock.ts";
import { driverAppUrl, exchange, linkAction, linkVersion, markOffline, mergeView } from "./link.ts";
import { firebaseConfigured, googleIdToken } from "./firebase.ts";

export const isMock = (process.env.NEXT_PUBLIC_APP_MODE ?? "mock") === "mock";
/** "Continue with Google" (Firebase) shows in shared mode once the Firebase settings are there. */
export const googleSignIn = !isMock && firebaseConfigured;
const storageKey = "parkfee-owner-workspace-v1";
const sessionKey = "parkfee-owner-session-v1";
const accountsKey = "parkfee-owner-test-accounts-v1";
/** Photos go to the shared listing-photos bucket under the owner's own folder (its storage policy allows that). */
const mediaBucket = "listing-photos";
const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "");
let supabaseClient: SupabaseClient | undefined;

function supabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("The shared Supabase connection is missing.");
  return supabaseClient ??= createClient(url, key);
}

/** An error from the ParkFee backend, with its HTTP status. */
export class BackendError extends Error {
  readonly status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

/** One call to the shared ParkFee API (NEXT_PUBLIC_API_BASE_URL, e.g. https://parkfee.app/api). */
async function backend<T>(path: string, init: { body?: unknown; method?: string; token?: string } = {}): Promise<T> {
  if (!baseUrl) throw new Error("The shared ParkFee API URL is missing.");
  let response: Response;
  try {
    response = await fetch(baseUrl + path, {
      method: init.method ?? (init.body === undefined ? "GET" : "POST"),
      cache: "no-store",
      headers: { ...(init.token ? { Authorization: "Bearer " + init.token } : {}), ...(init.body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new BackendError("ParkFee can't be reached. Check your connection and try again.", 0);
  }
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new BackendError(data?.message ?? data?.error?.message ?? "ParkFee could not complete this request.", response.status);
  }
  if (response.status === 204) return undefined as T;
  return response.json();
}

/**
 * The owner API. Sends the Supabase access token; the backend decides what
 * this account may do (host role, its own spaces only). Nothing in the
 * browser, such as a role in the token's metadata, is trusted.
 */
async function api<T>(path: string, body?: unknown, method?: string): Promise<T> {
  const { data, error } = await supabase().auth.getSession();
  if (error || !data.session) throw new Error("Sign in to your owner account.");
  return backend<T>("/owner" + path, { body, method, token: data.session.access_token });
}

/** GET/POST /api/owner/session: who is signed in, and whether they can host. */
export type OwnerSession = {
  user: { id: string; email: string | null; name: string | null; phone: string | null; avatarUrl: string | null };
  roles: string[];
  host: boolean;
  verification: string;
  suspended: boolean;
};

/**
 * Shared mode: the signed-in ParkFee account, with hosting turned on. Signing
 * in to the owner app means you want to host, so an account that only drives
 * so far gets the host role here (the same self-service step as "Become a
 * host" in the ParkFee app; spaces still need ParkFee's approval to go live).
 */
async function sharedOwnerId(): Promise<string | null> {
  const { data } = await supabase().auth.getSession();
  if (!data.session) return null;
  try {
    let me = await api<OwnerSession>("/session");
    if (me.suspended) throw new Error("This account is suspended. Contact ParkFee support to appeal.");
    if (!me.host) me = await api<OwnerSession>("/session", {});
    return me.user.id;
  } catch (issue) {
    if (issue instanceof BackendError && issue.status === 401) {
      // The session ended elsewhere (signed out, password changed, account removed).
      await supabase().auth.signOut({ scope: "local" }).catch(() => {});
      return null;
    }
    throw issue;
  }
}

function read<T>(key: string, fallback: T): T {
  const value = localStorage.getItem(key);
  return value ? JSON.parse(value) as T : fallback;
}

function ownerSession() {
  const raw = localStorage.getItem(sessionKey);
  if (raw === null) {
    demoSignIn();
    return demoOwnerId;
  }
  return raw || null;
}

function workspace(id = ownerSession()): Workspace {
  if (!id) throw new Error("Sign in to continue.");
  const stored = read<Workspace | null>(storageKey + id, null);
  if (!stored) throw new Error("The owner workspace could not be loaded.");
  const now = Date.now();
  let changed = false;
  const legacyPlates = new Map<string, string>();
  for (const booking of stored.bookings) {
    const vehicle = booking.vehicle as Booking["vehicle"] & { registration?: string };
    if (typeof vehicle.registration === "string") {
      const oldPlate = vehicle.registration;
      const clean = oldPlate.toUpperCase().replace(/[^A-Z0-9]/g, "");
      const prefix = /^\d{2}BH/.test(clean) ? "BH" : /^[A-Z]{2}/.exec(clean)?.[0];
      const masked = clean.length > 4 ? `${prefix ? prefix + " " : ""}•••• ${clean.slice(-4)}` : null;
      legacyPlates.set(oldPlate, displayPlate(masked));
      vehicle.plate_masked = masked;
      delete vehicle.registration;
      changed = true;
    }
    if (booking.status === "confirmed" && now >= checkInWindow(booking).noShowAt) {
      booking.status = "no_show";
      changed = true;
    }
  }
  if (expireMockRequests(stored, now)) changed = true;
  const ledger = JSON.stringify([stored.entries, stored.payout]);
  if (JSON.stringify([refreshLedger(stored, now).entries, stored.payout]) !== ledger) changed = true;
  for (const [raw, masked] of legacyPlates) {
    for (const notice of stored.notifications) {
      if (!raw) continue;
      notice.title = notice.title.replaceAll(raw, masked);
      notice.description = notice.description.replaceAll(raw, masked);
    }
  }
  return changed ? persist(stored) : stored;
}

function persist(state: Workspace) {
  localStorage.setItem(storageKey + state.owner.id, JSON.stringify(state));
  return state;
}

function demoSignIn() {
  if (!localStorage.getItem(storageKey + demoOwnerId)) persist(demoWorkspace());
  localStorage.setItem(sessionKey, demoOwnerId);
}

type LocalAccount = { id: string; salt: string; digest: string };
async function passwordDigest(password: string, salt: string) {
  const bytes = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", bytes.encode(password), "PBKDF2", false, ["deriveBits"]);
  const result = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: bytes.encode(salt), iterations: 100_000, hash: "SHA-256" }, key, 256);
  return Array.from(new Uint8Array(result)).map(byte => byte.toString(16).padStart(2, "0")).join("");
}

export const authService = {
  async session() {
    if (isMock) return ownerSession();
    return sharedOwnerId();
  },
  async login(email: string, password: string) {
    if (!isMock) {
      // The same ParkFee account as the driver app: one email and password for both.
      const { error } = await supabase().auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
      if (error) throw new Error(error.message === "Invalid login credentials" ? "Email or password is incorrect." : error.message === "Email not confirmed" ? "Confirm your email first: open the link we sent you." : error.message);
      return;
    }
    const account = read<Record<string, LocalAccount>>(accountsKey, {})[email.toLowerCase()];
    if (!account || await passwordDigest(password, account.salt) !== account.digest) throw new Error("Check your email and password, or open the demo workspace.");
    localStorage.setItem(sessionKey, account.id);
  },
  async register(name: string, email: string, password: string) {
    const issue = newPasswordIssue(password);
    if (issue) throw new Error(issue);
    email = email.toLowerCase();
    if (!isMock) {
      // Roles never come from sign-up data: hosting is turned on by the backend after the first sign-in.
      // The confirmation link opens the ParkFee app's /auth/confirm, which sends the person back here (docs/authentication.md).
      const { data, error } = await supabase().auth.signUp({ email, password, options: {
        data: { full_name: name.trim() }, emailRedirectTo: location.origin + "/login",
      } });
      if (error) throw error;
      return Boolean(data.session);
    }
    const accounts = read<Record<string, LocalAccount>>(accountsKey, {});
    if (accounts[email]) throw new Error("An owner account with this email already exists.");
    const owner = createOwner(name, email);
    const salt = crypto.randomUUID();
    const digest = await passwordDigest(password, salt);
    const currentAccounts = read<Record<string, LocalAccount>>(accountsKey, {});
    if (currentAccounts[email]) throw new Error("An owner account with this email already exists.");
    persist(emptyWorkspace(owner));
    localStorage.setItem(accountsKey, JSON.stringify({ ...currentAccounts, [email]: { id: owner.id, salt, digest } }));
    localStorage.setItem(sessionKey, owner.id);
    return true;
  },
  async logout() {
    if (isMock) localStorage.setItem(sessionKey, "");
    else {
      const { error } = await supabase().auth.signOut();
      if (error) throw error;
    }
  },
  async reset(email: string) {
    if (isMock) return false;
    const { error } = await supabase().auth.resetPasswordForEmail(email, { redirectTo: location.origin + "/reset-password" });
    if (error) throw error;
    return true;
  },
  async updatePassword(password: string) {
    const issue = newPasswordIssue(password);
    if (issue) throw new Error(issue);
    if (isMock) throw new Error("Password recovery requires the shared authentication service.");
    const { error } = await supabase().auth.updateUser({ password });
    if (error) throw error;
  },
  /**
   * Google through Firebase: the popup proves who you are, the ParkFee backend
   * swaps that for a session on your ParkFee account (created on first use).
   */
  async google() {
    if (isMock || !firebaseConfigured) throw new Error("Google sign-in needs the shared ParkFee backend and the Firebase settings.");
    // googleIdToken() opens the popup: nothing may be awaited before it, or the browser blocks the window.
    const idToken = await googleIdToken();
    const session = await backend<{ access_token: string; refresh_token: string }>("/auth/firebase", { body: { idToken } });
    const { error } = await supabase().auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token });
    if (error) throw error;
  },
  demo() { if (isMock) demoSignIn(); },
};

/** Mock mode with a driver app to talk to (NEXT_PUBLIC_DRIVER_APP_URL, "off" to work alone). */
export const linked = isMock && Boolean(driverAppUrl);

/**
 * Owner link round trip: send the spaces, take the drivers' bookings back.
 * The merge lands on a fresh read of the workspace, so an edit made while the
 * request was out isn't overwritten.
 */
async function syncWithDrivers(snapshot: Workspace) {
  try {
    const view = await exchange(snapshot, photoForDrivers);
    const fresh = workspace(snapshot.owner.id);
    return persist(mergeView(fresh, view));
  } catch {
    const fresh = workspace(snapshot.owner.id);
    return fresh.link?.state === "offline" ? fresh : persist(markOffline(fresh));
  }
}

type OwnerInput = Pick<Owner, "name" | "phone" | "bio" | "property" | "permission">;
export const ownerService = {
  async load() {
    if (!isMock) return api<Workspace>("/workspace");
    const state = workspace();
    return linked ? syncWithDrivers(state) : state;
  },
  async update(input: OwnerInput, submit = false) {
    if (!isMock) return api<Owner>("/profile", { ...input, submit }, "PATCH");
    const state = workspace();
    if (submit && (!input.permission || !input.name.trim() || !input.property.trim() || !/^[+\d][\d\s-]{8,17}$/.test(input.phone))) throw new Error("Add your name, phone and property, then confirm your permission.");
    state.owner = { ...state.owner, ...input, onboarded: state.owner.onboarded || submit,
      verification: submit && state.owner.verification !== "approved" ? "pending" : state.owner.verification };
    return persist(state).owner;
  },
  async settings(input: Preferences) {
    validateAvailability(input.availability);
    if (!Number.isSafeInteger(input.hourlyPaise) || input.hourlyPaise < 500 || input.hourlyPaise > 100_000) throw new Error("Enter an hourly rate between ₹5 and ₹1,000.");
    if (!isMock) return api<Preferences>("/settings", input, "PATCH");
    const state = workspace();
    state.owner.preferences = input;
    return persist(state).owner.preferences;
  },
  async support(message: string, bookingId?: string) {
    if (!isMock) return api<void>("/support", { message, bookingId });
    const state = workspace();
    if (bookingId) getBooking(state, bookingId);
    const key = storageKey + state.owner.id + "-support";
    const tickets = read<object[]>(key, []);
    localStorage.setItem(key, JSON.stringify([...tickets, { id: crypto.randomUUID(), message, bookingId, at: new Date().toISOString() }]));
  },
};

function getListing(state: Workspace, id: string) {
  const listing = state.listings.find(value => value.id === id && value.ownerId === state.owner.id);
  if (!listing) throw new Error("This parking space could not be found.");
  return listing;
}

function getBooking(state: Workspace, id: string) {
  const booking = state.bookings.find(value => value.id === id);
  if (!booking) throw new Error("This booking could not be found.");
  getListing(state, booking.listingId);
  return booking;
}

type Suggestion = { title: string; description: string; facilities: string[]; obstacles: string[]; missingPhotos: string[] };
export const parkingService = {
  async save(input: ListingInput, intent: "draft" | "submit" | "edit", id?: string) {
    if (!isMock) return api<Listing>(id ? "/parking/" + id : "/parking", { input, intent }, id ? "PATCH" : "POST");
    const state = workspace();
    const previous = id ? getListing(state, id) : undefined;
    if (previous?.status === "archived") throw new Error("Archived spaces cannot be edited.");
    if (intent !== "draft") validateAvailability(input.availability);
    if (intent === "submit" && !input.permission) throw new Error("Confirm that you are allowed to list this property.");
    if (previous) assertListingChange(previous, input, state.bookings);
    const listing: Listing = {
      ...input, id: previous?.id ?? crypto.randomUUID(), ownerId: state.owner.id,
      status: intent === "submit" ? "pending" : previous?.status ?? "draft",
      verification: intent === "submit" ? "pending" : previous?.verification ?? "unsubmitted",
      updatedAt: new Date().toISOString(),
    };
    state.listings = previous ? state.listings.map(value => value.id === listing.id ? listing : value) : [...state.listings, listing];
    persist(state);
    return listing;
  },
  async status(id: string, status: "live" | "paused" | "archived") {
    if (!isMock) return api<Listing>("/parking/" + id + "/status", { status });
    const state = workspace();
    const listing = getListing(state, id);
    if (listing.status === "archived") throw new Error("This space is already archived.");
    if (status === "live" && listing.verification !== "approved") throw new Error("This space must be approved before it can go live.");
    if (status === "paused" && listing.status !== "live") throw new Error("Only live listings can be paused.");
    if (status === "archived" && state.bookings.some(booking => booking.listingId === id && reserved(booking))) {
      throw new Error("Complete existing confirmed bookings before archiving this space.");
    }
    listing.status = status;
    listing.updatedAt = new Date().toISOString();
    persist(state);
    return listing;
  },
  async suggest(photos: Photo[]) {
    if (!photos.length) throw new Error("Add a photo to use the listing assistant.");
    if (!isMock) return api<Suggestion>("/parking/assistant", { photos: photos.map(photo => ({ category: photo.category, storagePath: photo.storagePath })) });
    return {
      title: "Private parking with driveway access",
      description: "Private parking with direct driveway access. Check the confirmed bay dimensions before booking.",
      facilities: [], obstacles: ["Check gate clearance and any low overhangs in person."],
      missingPhotos: !photos.some(photo => photo.category === "Entrance") ? ["A photo of the property entrance"] : [],
    };
  },
};

export const availabilityService = {
  async save(id: string, availability: Availability) {
    validateAvailability(availability);
    if (!isMock) return api<Listing>("/parking/" + id + "/availability", availability, "PUT");
    const state = workspace();
    const listing = getListing(state, id);
    if (listing.status === "archived") throw new Error("Archived spaces cannot be edited.");
    assertListingChange(listing, { ...listing, availability }, state.bookings);
    listing.availability = availability;
    persist(state);
    return listing;
  },
};

type BookingActionInput = { credential?: CheckInCredential; reason?: string; details?: string };

const lapsedMessage = "This request ran out before you answered, so the driver got a full refund.";

/**
 * The owner's own demo requests that weren't answered by their answer-by time
 * expire and are refunded in full (drivers' requests expire in the driver app).
 */
export function expireMockRequests(state: Workspace, now = Date.now()) {
  let changed = false;
  for (const booking of state.bookings) {
    if (booking.linked || booking.status !== "pending_approval" || !booking.answerBy || Date.parse(booking.answerBy) > now) continue;
    booking.status = "expired";
    if (booking.paymentStatus === "paid") booking.paymentStatus = "refunded";
    state.notifications.unshift({ id: crypto.randomUUID(), kind: "cancellation", title: "Request " + booking.reference + " expired",
      description: `It wasn't answered by ${formatTime(booking.answerBy)}, so ${booking.customer.name} was refunded in full (demo, no money moves).`, at: new Date(now).toISOString(), read: false, href: "/bookings/" + booking.id });
    changed = true;
  }
  return changed;
}

export function transitionMockBooking(state: Workspace, id: string, action: BookingAction, input: BookingActionInput = {}, now = Date.now()) {
  const booking = getBooking(state, id);
  if (action === "approve" || action === "reject") {
    expireMockRequests(state, now);
    if (booking.status === "expired" && booking.answerBy) throw new Error(lapsedMessage);
  }
  if (!canAct(booking, action, now)) throw new Error("This action is unavailable for the current booking status.");
  if (action === "approve") {
    // Pay first: a paid request is booked. One from before pay-first waits for payment, as it used to.
    booking.status = booking.paymentStatus === "paid" ? "confirmed" : "payment_pending";
  }
  if (action === "reject") {
    booking.status = "cancelled";
    booking.cancellation = { reason: "Owner declined the booking request", details: "" };
    if (booking.paymentStatus === "paid") booking.paymentStatus = "refunded";
  }
  if (action === "check_in") {
    const credential = input.credential;
    const verified = credential?.method === "qr"
      ? readCheckInQr(credential.qr_payload, booking, true)
      : credential?.otp === demoOtp;
    if (!verified) throw new Error("That demo code does not match this booking. Check the code and try again.");
    booking.status = "active";
    state.notifications.unshift({ id: crypto.randomUUID(), kind: "arrival", title: booking.customer.name + " has arrived",
      description: booking.vehicle.model + " · " + displayPlate(booking.vehicle.plate_masked), at: new Date().toISOString(), read: false, href: "/bookings/" + id });
  }
  if (action === "depart") {
    booking.status = "completed";
    booking.checkedOutAt = new Date(now).toISOString();
  }
  if (action === "approve_extension" && booking.extension) {
    const listing = getListing(state, booking.listingId);
    const end = booking.extension.endsAt;
    if (Date.parse(end) <= Date.parse(booking.endsAt)) throw new Error("The requested departure must be later than the current departure.");
    const conflict = state.bookings.some(other => other.id !== id && other.listingId === listing.id && other.bay === booking.bay && reserved(other) && overlaps(booking.endsAt, end, other.startsAt, other.endsAt));
    const blocked = listing.availability.blocks.some(block => overlaps(booking.endsAt, end, block.startsAt, block.endsAt));
    if (conflict || blocked) throw new Error("The requested extension overlaps another reservation or a blocked period.");
    booking.endsAt = end;
    delete booking.extension;
  }
  if (action === "reject_extension") delete booking.extension;
  if (action === "cancel") {
    if (!cancellationReasons.some(reason => reason === input.reason)) throw new Error("Choose a cancellation reason.");
    booking.status = "cancelled";
    booking.cancellation = { reason: input.reason!, details: input.details?.trim() ?? "" };
    if (booking.paymentStatus === "paid") booking.paymentStatus = "refund_pending";
    state.notifications.unshift({ id: crypto.randomUUID(), kind: "cancellation", title: "Booking " + booking.reference + " cancelled",
      description: booking.customer.name + " · " + booking.cancellation.reason, at: new Date().toISOString(), read: false, href: "/bookings/" + id });
  }
  // The ledger follows: an entry once confirmed, reversed by a full refund.
  refreshLedger(state, now);
  return booking;
}

/**
 * A payout request (demo): everything ready to pay out goes into one payout
 * record. Like the shared backend, it's a record for ParkFee to pay by bank
 * transfer; automatic payouts need Razorpay Route and the owner's KYC.
 */
export function requestMockPayout(state: Workspace, now = Date.now()): Payout {
  refreshLedger(state, now);
  if (!state.payout.account) throw new Error("Add a payout account first.");
  if (state.payout.history.some(item => item.status === "processing")) throw new Error("Your last payout request is still being paid. You can ask again once it's done.");
  const ready = state.entries.filter(entry => entry.status === "available");
  if (!ready.length) throw new Error("Nothing is ready to pay out yet. Earnings are ready a day after each booking ends.");
  const payout: Payout = { id: crypto.randomUUID(), amountPaise: totalNet(ready), at: new Date(now).toISOString(), status: "processing", reference: null, bookings: ready.length };
  for (const entry of ready) { entry.status = "in_payout"; entry.payoutId = payout.id; }
  state.payout.history.unshift(payout);
  state.notifications.unshift({ id: crypto.randomUUID(), kind: "payout", title: "Payout requested",
    description: `${money(payout.amountPaise)} for ${ready.length} booking${ready.length === 1 ? "" : "s"}. ParkFee pays it to your account by bank transfer.`, at: payout.at, read: false, href: "/payouts" });
  refreshLedger(state, now);
  return payout;
}

/** Demo only: what ParkFee does once the bank transfer has gone (payout_mark in the shared backend). */
export function markMockPayoutSent(state: Workspace, id: string, now = Date.now()) {
  const payout = state.payout.history.find(item => item.id === id);
  if (!payout || payout.status !== "processing") throw new Error("This payout isn't waiting to be paid.");
  payout.status = "settled";
  payout.at = new Date(now).toISOString();
  payout.reference = "DEMO-UTR-" + id.slice(0, 8).toUpperCase();
  for (const entry of state.entries) if (entry.payoutId === id) entry.status = "settled";
  state.notifications.unshift({ id: crypto.randomUUID(), kind: "payout", title: "Payout sent",
    description: `${money(payout.amountPaise)} was sent to ${state.payout.account?.masked ?? "your account"} (demo, no money moves).`, at: payout.at, read: false, href: "/payouts" });
  refreshLedger(state, now);
  return payout;
}

export const bookingService = {
  async action(id: string, action: BookingAction, input: BookingActionInput = {}) {
    if (!isMock) return api<Booking>("/bookings/" + id + "/actions", { action, ...input });
    const state = workspace();
    const current = getBooking(state, id);
    if (current.linked) {
      // A driver's booking from the ParkFee app: the link checks it (and the driver's code) and tells the driver app.
      if (!canAct(current, action)) throw new Error("This action is unavailable for the current booking status.");
      const updated = await linkAction(state.owner.id, id, action, input);
      persist(mergeView(workspace(state.owner.id), { bookings: [updated] }, { only: true }));
      return updated;
    }
    const booking = transitionMockBooking(state, id, action, input);
    persist(state);
    return booking;
  },
};

export const earningsService = {
  async entries() { return isMock ? workspace().entries : api<Workspace["entries"]>("/transactions"); },
};

export const payoutService = {
  async request() {
    if (!isMock) return api<void>("/payouts/requests", {});
    const state = workspace();
    requestMockPayout(state);
    persist(state);
  },
  /** Demo only: mark a requested payout as sent. */
  async markSent(id: string) {
    if (!isMock) throw new Error("ParkFee marks payouts as sent once the bank transfer has gone.");
    const state = workspace();
    markMockPayoutSent(state, id);
    persist(state);
  },
};

export const notificationService = {
  async markRead(id?: string) {
    if (!isMock) return api<void>("/notifications/read", { id });
    const state = workspace();
    state.notifications = state.notifications.map(item => !id || item.id === id ? { ...item, read: true } : item);
    persist(state);
  },
  subscribe(ownerId: string, callback: () => void) {
    if (isMock) {
      const listener = (event: StorageEvent) => { if (event.key === storageKey + ownerId) callback(); };
      window.addEventListener("storage", listener);
      // Driver bookings arrive through the link: check its version every few seconds and reload when it moves.
      let last = read<Workspace | null>(storageKey + ownerId, null)?.link;
      const poll = linked ? window.setInterval(() => {
        if (document.visibilityState !== "visible") return;
        void linkVersion().then(({ epoch, version }) => {
          last = read<Workspace | null>(storageKey + ownerId, null)?.link ?? last;
          if (last?.state !== "connected" || epoch !== last.epoch || version !== last.version) callback();
        }, () => { if (last?.state === "connected") callback(); });
      }, 4000) : undefined;
      return () => { window.removeEventListener("storage", listener); if (poll) window.clearInterval(poll); };
    }
    const client = supabase();
    // The shared notifications table (in the supabase_realtime publication); RLS keeps it to this owner's rows.
    const channel = client.channel("owner-notifications-" + ownerId).on("postgres_changes", {
      event: "*", schema: "public", table: "notifications", filter: "user_id=eq." + ownerId,
    }, callback).subscribe();
    return () => { void client.removeChannel(channel); };
  },
  async enablePush() {
    if (isMock) throw new Error("Web push requires the shared ParkFee backend.");
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) throw new Error("This browser does not support web push.");
    const { publicKey } = await api<{ publicKey: string }>("/notifications/push-key");
    const bytes = Uint8Array.from(atob(publicKey.replace(/-/g, "+").replace(/_/g, "/")), char => char.charCodeAt(0));
    const registration = await navigator.serviceWorker.register("/owner-sw.js");
    const subscription = await registration.pushManager.getSubscription() ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
    await api<void>("/notifications/subscriptions", subscription.toJSON());
  },
  async disablePush() {
    if (isMock || !("serviceWorker" in navigator)) return;
    const registration = await navigator.serviceWorker.getRegistration("/");
    const subscription = await registration?.pushManager.getSubscription();
    if (subscription) {
      await api<void>("/notifications/subscriptions", { endpoint: subscription.endpoint }, "DELETE");
      await subscription.unsubscribe();
    }
  },
};

function compress(file: File): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const source = URL.createObjectURL(file);
    image.onerror = () => { URL.revokeObjectURL(source); reject(new Error("Choose a supported JPG, PNG or WebP image.")); };
    image.onload = () => {
      URL.revokeObjectURL(source);
      const scale = Math.min(1, 1440 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) { reject(new Error("This browser could not process the photograph.")); return; }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("The photo could not be compressed.")), "image/webp", 0.75);
    };
    image.src = source;
  });
}

function photoDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("parkfee-owner-photos", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("photos");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Photos for the driver app, which runs on another origin: demo photos as data: URLs, static ones as absolute URLs. */
const forDrivers = new Map<string, string>();
async function photoForDrivers(photo: Photo) {
  if (!photo.url.startsWith("mock:")) return /^https?:/.test(photo.url) ? photo.url : new URL(photo.url, location.origin).href;
  const cached = forDrivers.get(photo.id);
  if (cached) return cached;
  const source = await photoService.source(photo);
  if (!source) return "";
  try {
    const blob = await (await fetch(source)).blob();
    const url = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    forDrivers.set(photo.id, url);
    return url;
  } finally { URL.revokeObjectURL(source); }
}

export const photoService = {
  async upload(file: File, category: Photo["category"], progress: (value: number) => void): Promise<Photo> {
    if (!file.type.startsWith("image/") || file.size > 15_000_000) throw new Error("Choose an image under 15 MB.");
    progress(10);
    const blob = await compress(file);
    progress(55);
    const id = crypto.randomUUID();
    if (!isMock) {
      const ownerId = await authService.session();
      if (!ownerId) throw new Error("Sign in to upload a photo.");
      const storagePath = ownerId + "/" + id + (blob.type === "image/webp" ? ".webp" : ".png");
      const { error } = await supabase().storage.from(mediaBucket).upload(storagePath, blob, { contentType: blob.type });
      if (error) throw error;
      progress(100);
      return { id, category, url: "", storagePath };
    }
    const ownerId = ownerSession();
    if (!ownerId) throw new Error("Sign in to upload a photo.");
    const db = await photoDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction("photos", "readwrite");
        transaction.objectStore("photos").put(blob, ownerId + "/" + id);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally { db.close(); }
    progress(100);
    return { id, category, url: "mock:" + id };
  },
  async source(photo: Photo) {
    if (photo.storagePath) {
      const { data, error } = await supabase().storage.from(mediaBucket).createSignedUrl(photo.storagePath, 3600);
      if (error) throw error;
      return data.signedUrl;
    }
    if (!photo.url.startsWith("mock:")) return photo.url;
    const ownerId = ownerSession();
    if (!ownerId) return "";
    const db = await photoDb();
    try {
      const blob = await new Promise<Blob | undefined>((resolve, reject) => {
        const request = db.transaction("photos").objectStore("photos").get(ownerId + "/" + photo.id);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      return blob ? URL.createObjectURL(blob) : "";
    } finally { db.close(); }
  },
};
