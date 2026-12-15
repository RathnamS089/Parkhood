/**
 * Spaces listed in the host workspace, as the owner link last reported them
 * (see backend/lib/owner-link). Mock mode only.
 *
 * - In the browser the driver app's sync fills this, and keeps a copy in
 *   localStorage so bookings on these spaces still open after a reload or
 *   while the link server is down.
 * - On the server the link store fills it, so the rush line (backend/lib/rush)
 *   knows these spaces' hours and taken bays too.
 *
 * Kept on globalThis because Next.js can load this module more than once on
 * the server (one copy per route bundle).
 */
import type { MockListing } from "./fixtures";

export const LINKED_KEY = "parkfee.linked.v1";

/** The browser's offline copy. Same JSON as the driver app's storage helper; nothing on the server. */
function readOffline(): MockListing[] {
  try {
    const raw = typeof window !== "undefined" ? window.localStorage?.getItem(LINKED_KEY) : null;
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? (list as MockListing[]) : [];
  } catch {
    return [];
  }
}

interface Registry { byId: Map<string, MockListing>; loaded: boolean }
const g = globalThis as unknown as { __parkfeeLinkedListings?: Registry };

function registry(): Registry {
  const r = (g.__parkfeeLinkedListings ??= { byId: new Map(), loaded: false });
  if (!r.loaded) {
    r.loaded = true;
    if (typeof window !== "undefined") for (const l of readOffline()) if (l?.id && l.linked) r.byId.set(l.id, l);
  }
  return r;
}

export function linkedListing(id: string): MockListing | null {
  return registry().byId.get(id) ?? null;
}

export function linkedListings(): MockListing[] {
  return [...registry().byId.values()];
}

export const isLinkedId = (id: string) => registry().byId.has(id);

/**
 * Replace the set. Spaces that drop out of the link (say the link server
 * restarted and the host workspace hasn't published again yet) are kept, marked
 * not bookable, so existing bookings on them still show.
 */
export function setLinkedListings(list: MockListing[], opts: { persist?: boolean; keepMissing?: boolean } = {}) {
  const r = registry();
  const next = new Map(list.map((l) => [l.id, l]));
  if (opts.keepMissing !== false) {
    for (const [id, old] of r.byId) if (!next.has(id) && old.linked) next.set(id, { ...old, linked: { ...old.linked, bookable: false } });
  }
  r.byId = next;
  if (opts.persist && typeof window !== "undefined") {
    try {
      window.localStorage?.setItem(LINKED_KEY, JSON.stringify([...next.values()].map(withoutInlinePhotos)));
    } catch {
      // A full localStorage only loses the offline copy.
    }
  }
}

/** Owner photos come as data URLs; the offline copy leaves them out so it can't crowd out the mock store. */
function withoutInlinePhotos(l: MockListing): MockListing {
  if (!l.linked) return l;
  const strip = <T extends { url: string } | null>(p: T): T => (p && p.url.startsWith("data:") ? { ...p, url: "" } : p);
  return { ...l, linked: { ...l.linked, photos: l.linked.photos.map(strip), entrance_photo: strip(l.linked.entrance_photo) } };
}

/** Tests only. */
export function resetLinkedListings() {
  g.__parkfeeLinkedListings = { byId: new Map(), loaded: true };
}
