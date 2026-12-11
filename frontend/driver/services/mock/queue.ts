/** MOCK waiting queue: offers released time to the next driver in line. */
import { RULES } from "@shared/driver/config";
import { findListing, intervalFree } from "./engine";
import { notify, setQueueHook, type MockState } from "./store";

function offerFreedTime(s: MockState, now: number) {
  const waiting = s.waitlist.filter((w) => w.status === "waiting").sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  for (const w of waiting) {
    const l = findListing(w.listing_id);
    if (!l) continue;
    // One live offer per listing and time at a time: first come, first served.
    const busy = s.waitlist.some((o) => o.status === "offered" && o.listing_id === w.listing_id && Date.parse(o.starts_at) < Date.parse(w.ends_at) && Date.parse(o.ends_at) > Date.parse(w.starts_at));
    if (busy) continue;
    const from = Math.max(Date.parse(w.starts_at), Math.floor(now / (RULES.slotMinutes * 60_000)) * RULES.slotMinutes * 60_000);
    if (from >= Date.parse(w.ends_at)) continue;
    if (!intervalFree(l, from, Date.parse(w.ends_at), now, s)) continue;
    w.status = "offered";
    w.offer_expires_at = new Date(now + RULES.waitlistOfferMinutes * 60_000).toISOString();
    notify(s, w.user_id, {
      kind: "booking", title: "A slot opened up for you",
      body: `${l.title} is free for your time. Accept within ${RULES.waitlistOfferMinutes} minutes or it goes to the next driver.`,
      href: "/bookings?tab=upcoming",
    });
  }
}

setQueueHook(offerFreedTime);
export {};
