/**
 * waitlistService: the waiting queue for booked time. When a booking is
 * cancelled or becomes a no-show (not checked in 10 minutes after the start),
 * the first driver waiting for that time is offered it and has 5 minutes to
 * accept; accepting books it straight away (paid in cash on arrival).
 */
import { APP_MODE, RULES } from "@shared/driver/config";
import type { Booking, WaitlistEntry } from "@shared/driver/types";
import { validateWindow } from "./availability";
import { insertMockBooking } from "./booking";
import { ServiceError } from "./errors";
import { request } from "./http";
import { toBooking } from "./mock/bookings";
import { findListing, intervalFree } from "./mock/engine";
import { photosFor, siteFor } from "@shared/mock/fixtures";
import "./mock/queue";
import { requireUserId } from "./mock/session";
import { latency, mutate, slotMs, sweep, uuid, type MockState, type MockWaitlist } from "./mock/store";

export interface JoinWaitlistInput { parking_id: string; vehicle_id: string; starts_at: string; ends_at: string; terms_version: string }

export interface WaitlistService {
  list(): Promise<WaitlistEntry[]>;
  join(input: JoinWaitlistInput): Promise<WaitlistEntry>;
  leave(id: string): Promise<void>;
  /** Accept an offer: books the time (confirmed; cash on arrival). */
  accept(id: string): Promise<Booking>;
}

function toEntry(s: MockState, w: MockWaitlist): WaitlistEntry {
  const l = findListing(w.listing_id)!;
  const ahead = s.waitlist.filter((o) => o.listing_id === w.listing_id && o.status === "waiting" && Date.parse(o.created_at) < Date.parse(w.created_at)
    && Date.parse(o.starts_at) < Date.parse(w.ends_at) && Date.parse(o.ends_at) > Date.parse(w.starts_at)).length;
  return {
    id: w.id, parking: { id: l.id, title: l.title, approx_area: l.approx_area, cover_photo: photosFor(l)[0], is_mock: true },
    vehicle_id: w.vehicle_id, starts_at: w.starts_at, ends_at: w.ends_at, status: w.status, position: ahead + 1,
    offer_expires_at: w.offer_expires_at, booking_id: w.booking_id, created_at: w.created_at,
  };
}

export const mockWaitlist: WaitlistService & { simulateRelease(id: string): Promise<WaitlistEntry> } = {
  async list() {
    await latency(250);
    const uid = requireUserId();
    return mutate((s) => {
      sweep(s);
      return s.waitlist.filter((w) => w.user_id === uid && w.status !== "left").sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at)).map((w) => toEntry(s, w));
    });
  },
  async join(input) {
    await latency(400);
    const uid = requireUserId();
    return mutate((s) => {
      sweep(s);
      const l = findListing(input.parking_id);
      if (!l) throw new ServiceError("Parking not found.", "not_found", 404);
      if (!s.vehicles.some((v) => v.id === input.vehicle_id && v.owner_id === uid)) throw new ServiceError("Choose one of your vehicles.", "validation", 422);
      if (!s.driverDetails[uid]) throw new ServiceError("Add your driving licence and ID first.", "validation", 422);
      if (input.terms_version !== siteFor(l).terms_version) throw new ServiceError("The owner's terms changed. Read and accept them again.", "conflict", 409);
      const now = Date.now();
      const err = validateWindow(l, input.starts_at, input.ends_at, now);
      if (err) throw new ServiceError(err, "validation", 422);
      if (intervalFree(l, Date.parse(input.starts_at), Date.parse(input.ends_at), now, s)) throw new ServiceError("That time is free. Book it directly.", "conflict", 409);
      const dup = s.waitlist.find((w) => w.user_id === uid && w.listing_id === l.id && w.starts_at === input.starts_at && w.ends_at === input.ends_at && (w.status === "waiting" || w.status === "offered"));
      if (dup) return toEntry(s, dup);
      const w: MockWaitlist = {
        id: uuid(), user_id: uid, listing_id: l.id, vehicle_id: input.vehicle_id, starts_at: input.starts_at, ends_at: input.ends_at,
        terms_version: input.terms_version, status: "waiting", offer_expires_at: null, booking_id: null, created_at: new Date(now).toISOString(),
      };
      s.waitlist.push(w);
      return toEntry(s, w);
    });
  },
  async leave(id) {
    await latency(250);
    const uid = requireUserId();
    mutate((s) => {
      const w = s.waitlist.find((x) => x.id === id && x.user_id === uid);
      if (!w) throw new ServiceError("Queue entry not found.", "not_found", 404);
      if (w.status === "waiting" || w.status === "offered") w.status = "left";
      sweep(s); // the offer passes to the next driver
    });
  },
  async accept(id) {
    await latency(450);
    const uid = requireUserId();
    return mutate((s) => {
      sweep(s);
      const w = s.waitlist.find((x) => x.id === id && x.user_id === uid);
      if (!w) throw new ServiceError("Queue entry not found.", "not_found", 404);
      if (w.status !== "offered") throw new ServiceError(w.status === "expired" ? "This offer expired and went to the next driver." : "There's no offer to accept yet.", "conflict", 409);
      const now = Date.now();
      // Late offers (released after the start) only cover the time that is left.
      const from = Math.max(Date.parse(w.starts_at), Math.floor(now / slotMs) * slotMs);
      const b = insertMockBooking(s, uid, { parking_id: w.listing_id, vehicle_id: w.vehicle_id, starts_at: new Date(from).toISOString(), ends_at: w.ends_at, terms_version: w.terms_version }, `waitlist-${w.id}`, { forceInstant: true });
      w.status = "accepted";
      w.booking_id = b.id;
      return toBooking(b, now);
    });
  },
  /** MOCK ONLY: pretend the driver holding this time didn't show up (or cancelled), so it's released to the queue. */
  async simulateRelease(id) {
    await latency(300);
    const uid = requireUserId();
    return mutate((s) => {
      const w = s.waitlist.find((x) => x.id === id && x.user_id === uid);
      if (!w) throw new ServiceError("Queue entry not found.", "not_found", 404);
      for (let t = Date.parse(w.starts_at); t < Date.parse(w.ends_at); t += slotMs) {
        const key = `${w.listing_id}:${t}`;
        if (!s.released.includes(key)) s.released.push(key);
      }
      sweep(s);
      return toEntry(s, w);
    });
  },
};

export const sharedWaitlist: WaitlistService = {
  list: () => request<WaitlistEntry[]>("/driver/waitlist"),
  join: (input) => request<WaitlistEntry>("/driver/waitlist", { method: "POST", body: input }),
  leave: async (id) => { await request(`/driver/waitlist/${id}`, { method: "DELETE" }); },
  accept: (id) => request<Booking>(`/driver/waitlist/${id}/accept`, { method: "POST" }),
};

export const waitlistService: WaitlistService = APP_MODE === "shared" ? sharedWaitlist : mockWaitlist;
export const WAITLIST_RULES = { offerMinutes: RULES.waitlistOfferMinutes, noShowMinutes: RULES.noShowGraceMinutes };
