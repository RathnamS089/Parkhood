"use client";
/**
 * The host workspace's services (the /host screens). One app, one login: the
 * host is whoever is signed in on the driver side, and Host is a mode of the
 * same account.
 *
 * - mock (default): the workspace lives in this browser's localStorage, one
 *   per mock account, photos in IndexedDB. The demo driver account hosts two
 *   sample spaces; other accounts start hosting from an empty workspace. The
 *   owner link (./link.ts) shares spaces and bookings with the driver side,
 *   also across browsers, while the server allows it.
 * - shared: the /api/owner routes of this app (docs/owner-workspace.md), with
 *   the session cookie. The backend decides what this account may do (host
 *   role, its own spaces only); nothing in the browser is trusted for that.
 *   Photos go straight to the listing-photos bucket under the host's folder,
 *   and notifications arrive over Supabase Realtime.
 */
import { API_BASE_URL, isMockMode } from "@shared/driver/config";
import { MOCK_USER } from "@shared/mock/fixtures";
import {
  checkInWindow, refreshLedger, validateAvailability, assertListingChange, canAct, reserved,
  type Availability, type Booking, type BookingAction, type Listing, type ListingInput,
  type Owner, type Photo, type Preferences, type Workspace,
} from "@shared/owner/domain";
import { load as loadDriverMock } from "@/driver/services/mock/store";
import { getBrowserClient } from "@/lib/supabase/client";
import { createOwner, demoWorkspace, emptyWorkspace } from "./mock/demo";
import { expireMockRequests, getBooking, getListing, transitionMockBooking, type BookingActionInput } from "./mock/engine";
import { LinkOff, exchange, linkAbsent, linkAction, linkVersion, markOffline, mergeView } from "./link";

export const isMock = isMockMode;
/** Photos go to the shared listing-photos bucket under the host's own folder (its storage policy allows that). */
const mediaBucket = "listing-photos";
const storageKey = "parkfee.host.v1:";

/** An error from the ParkFee backend, with its HTTP status. */
export class BackendError extends Error {
  readonly status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

/** One call to this app's /api/owner routes, with the session cookie. */
async function api<T>(path: string, body?: unknown, method?: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(API_BASE_URL + "/owner" + path, {
      method: method ?? (body === undefined ? "GET" : "POST"),
      cache: "no-store",
      credentials: "same-origin",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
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

/* ------------------------------ mock storage ------------------------------ */

/** The signed-in mock account (the driver side's mock session). */
function mockAccount() {
  const s = loadDriverMock();
  const account = s.accounts.find(a => a.user.id === s.sessionUserId);
  if (!account) throw new BackendError("Sign in to continue.", 401);
  return account.user;
}

function read<T>(key: string, fallback: T): T {
  const value = localStorage.getItem(key);
  return value ? JSON.parse(value) as T : fallback;
}

function persist(state: Workspace) {
  localStorage.setItem(storageKey + state.owner.id, JSON.stringify(state));
  return state;
}

/** The demo driver hosts the sample spaces from the start; anyone else starts hosting first. */
function stored(id: string): Workspace | null {
  const state = read<Workspace | null>(storageKey + id, null);
  if (state || id !== MOCK_USER.id) return state;
  const user = mockAccount();
  return persist(demoWorkspace({ id: user.id, name: user.full_name ?? MOCK_USER.full_name, email: user.email, phone: user.phone }));
}

function workspace(id = mockAccount().id): Workspace {
  const state = stored(id);
  if (!state) throw new BackendError("Start hosting to open your host workspace.", 403);
  const now = Date.now();
  let changed = false;
  for (const booking of state.bookings) {
    if (booking.status === "confirmed" && now >= checkInWindow(booking).noShowAt) {
      booking.status = "no_show";
      changed = true;
    }
  }
  if (expireMockRequests(state, now)) changed = true;
  // Workspaces saved before cash on arrival: bookings get a cash field, payouts go.
  if (migrateToCash(state)) changed = true;
  const ledger = JSON.stringify(state.entries);
  if (JSON.stringify(refreshLedger(state).entries) !== ledger) changed = true;
  return changed ? persist(state) : state;
}

function migrateToCash(state: Workspace) {
  const old = state as Workspace & { payout?: unknown };
  let changed = "payout" in old;
  delete old.payout;
  for (const booking of state.bookings as (Workspace["bookings"][number] & { paymentStatus?: string; refundPaise?: number })[]) {
    if (booking.cash) continue;
    const owed = ["confirmed", "active", "completed", "disputed", "pending_approval"].includes(booking.status);
    booking.cash = { amountPaise: booking.parkingFeePaise ?? booking.expectedPaise, status: !owed ? "none" : booking.status === "completed" ? "received" : "due", receivedAt: booking.status === "completed" ? booking.endsAt : null, reportedAt: null };
    booking.expectedPaise = booking.cash.amountPaise;
    if ((booking.status as string) === "payment_pending") booking.status = "expired";
    delete booking.paymentStatus;
    delete booking.refundPaise;
    changed = true;
  }
  return changed;
}

/* --------------------------------- account -------------------------------- */

/** GET/POST /api/owner/session: who is signed in, and whether they host yet. */
export type HostAccess =
  | { signedIn: false }
  | { signedIn: true; userId: string; host: boolean; suspended: boolean };

type OwnerSession = { user: { id: string }; roles: string[]; host: boolean; verification: string; suspended: boolean };

export const hostAccount = {
  async check(): Promise<HostAccess> {
    if (isMock) {
      const s = loadDriverMock();
      if (!s.sessionUserId) return { signedIn: false };
      return { signedIn: true, userId: s.sessionUserId, host: Boolean(stored(s.sessionUserId)), suspended: false };
    }
    try {
      const me = await api<OwnerSession>("/session");
      return { signedIn: true, userId: me.user.id, host: me.host, suspended: me.suspended };
    } catch (issue) {
      if (issue instanceof BackendError && issue.status === 401) return { signedIn: false };
      throw issue;
    }
  },
  /** Turns on hosting for this account (the same self-service step for everyone; spaces still need ParkFee's approval). */
  async start() {
    if (!isMock) { await api<OwnerSession>("/session", {}); return; }
    const user = mockAccount();
    if (!stored(user.id)) persist(emptyWorkspace(createOwner(user.full_name ?? "", user.email, user.id)));
  },
};

/** Owner link: send the spaces, take the drivers' bookings back. The merge lands on a fresh read, so an edit made meanwhile isn't lost. */
async function syncWithDrivers(snapshot: Workspace) {
  if (linkAbsent()) return snapshot;
  try {
    const view = await exchange(snapshot, photoForDrivers);
    return persist(mergeView(workspace(snapshot.owner.id), view));
  } catch (issue) {
    if (issue instanceof LinkOff) return snapshot;
    const fresh = workspace(snapshot.owner.id);
    return fresh.link?.state === "offline" ? fresh : persist(markOffline(fresh));
  }
}

type OwnerInput = Pick<Owner, "name" | "phone" | "bio" | "property" | "permission">;
export const ownerService = {
  async load() {
    if (!isMock) return api<Workspace>("/workspace");
    return syncWithDrivers(workspace());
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
    const key = storageKey + state.owner.id + ":support";
    const tickets = read<object[]>(key, []);
    localStorage.setItem(key, JSON.stringify([...tickets, { id: crypto.randomUUID(), message, bookingId, at: new Date().toISOString() }]));
  },
};

/* --------------------------------- spaces --------------------------------- */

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

/* ------------------------------ bookings, cash ------------------------------ */

export const bookingService = {
  async action(id: string, action: BookingAction, input: BookingActionInput = {}) {
    if (!isMock) return api<Booking>("/bookings/" + id + "/actions", { action, ...input });
    const state = workspace();
    const current = getBooking(state, id);
    if (current.linked) {
      // A driver's booking: the link checks it (and the driver's code) and tells the driver side.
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

/* ------------------------------ notifications ------------------------------ */

export const notificationService = {
  async markRead(id?: string) {
    if (!isMock) return api<void>("/notifications/read", { id });
    const state = workspace();
    state.notifications = state.notifications.map(item => !id || item.id === id ? { ...item, read: true } : item);
    persist(state);
  },
  /** Calls back when the workspace may have changed elsewhere: another tab, the owner link, or the database. */
  subscribe(ownerId: string, callback: () => void) {
    if (isMock) {
      const listener = (event: StorageEvent) => { if (event.key === storageKey + ownerId) callback(); };
      window.addEventListener("storage", listener);
      // Driver bookings arrive through the link: check its version every few seconds and reload when it moves.
      let last = read<Workspace | null>(storageKey + ownerId, null)?.link;
      const poll = window.setInterval(() => {
        if (linkAbsent() || document.visibilityState !== "visible") return;
        void linkVersion().then(({ epoch, version }) => {
          last = read<Workspace | null>(storageKey + ownerId, null)?.link ?? last;
          if (last?.state !== "connected" || epoch !== last.epoch || version !== last.version) callback();
        }, issue => { if (!(issue instanceof LinkOff) && last?.state === "connected") callback(); });
      }, 4000);
      return () => { window.removeEventListener("storage", listener); window.clearInterval(poll); };
    }
    const client = getBrowserClient();
    // The shared notifications table (in the supabase_realtime publication); RLS keeps it to this owner's rows.
    const channel = client.channel("host-notifications-" + ownerId).on("postgres_changes", {
      event: "*", schema: "public", table: "notifications", filter: "user_id=eq." + ownerId,
    }, callback).subscribe();
    return () => { void client.removeChannel(channel); };
  },
  async enablePush() {
    if (isMock) throw new Error("Web push needs the shared ParkFee backend.");
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) throw new Error("This browser does not support web push.");
    const { publicKey } = await api<{ publicKey: string }>("/notifications/push-key");
    const bytes = Uint8Array.from(atob(publicKey.replace(/-/g, "+").replace(/_/g, "/")), char => char.charCodeAt(0));
    // The app's one service worker (public/sw.js) shows the pushes.
    const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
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

/* ---------------------------------- photos --------------------------------- */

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
    const request = indexedDB.open("parkfee-host-photos", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("photos");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Photos for drivers in other browsers: this browser's demo photos as data: URLs, static ones as absolute URLs. */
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
      const access = await hostAccount.check();
      if (!access.signedIn) throw new Error("Sign in to upload a photo.");
      const storagePath = access.userId + "/" + id + (blob.type === "image/webp" ? ".webp" : ".png");
      const { error } = await getBrowserClient().storage.from(mediaBucket).upload(storagePath, blob, { contentType: blob.type });
      if (error) throw error;
      progress(100);
      return { id, category, url: "", storagePath };
    }
    const ownerId = mockAccount().id;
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
      const { data, error } = await getBrowserClient().storage.from(mediaBucket).createSignedUrl(photo.storagePath, 3600);
      if (error) throw error;
      return data.signedUrl;
    }
    if (!photo.url.startsWith("mock:")) return photo.url;
    let ownerId: string;
    try { ownerId = mockAccount().id; } catch { return ""; }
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

