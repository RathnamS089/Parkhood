export const bookingStatuses = [
  "pending_approval", "payment_pending", "confirmed", "active", "completed",
  "cancelled", "expired", "no_show", "disputed",
] as const;
export type BookingStatus = (typeof bookingStatuses)[number];
export type PaymentStatus = "unpaid" | "paid" | "refund_pending" | "refunded";
export type Verification = "unsubmitted" | "pending" | "approved" | "rejected";
export type ListingStatus = "draft" | "pending" | "live" | "paused" | "archived";
export type Theme = "light" | "dark" | "system";

export const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export const facilities = ["Covered parking", "Open parking", "CCTV", "Lighting", "Security", "Gate", "EV charging", "Independent access"] as const;
export const vehicles = ["Hatchback", "Sedan", "SUV", "Motorcycle", "EV"] as const;
export const photoCategories = ["Parking space", "Entrance", "Access route", "Additional"] as const;
export const cancellationReasons = ["Parking unavailable", "Emergency", "Maintenance", "Incorrect availability", "Access issue", "Other"] as const;
export const notificationKinds = ["new_booking", "approval", "arrival", "starting", "ending", "extension", "cancellation", "overstay", "payment", "payout", "verification", "review", "message"] as const;

export interface Weekday {
  day: (typeof weekdays)[number];
  enabled: boolean;
  opens: string;
  closes: string;
  overnight: boolean;
}

export interface Availability {
  week: Weekday[];
  blocks: { id: string; startsAt: string; endsAt: string }[];
  vacation: boolean;
  bufferMinutes: number;
  noticeMinutes: number;
}

export interface Photo {
  id: string;
  url: string;
  category: (typeof photoCategories)[number];
  storagePath?: string;
}

export interface ListingInput {
  title: string;
  description: string;
  address: string;
  area: string;
  entranceLocation: string;
  latitude: number | null;
  longitude: number | null;
  propertyType: string;
  capacity: number;
  length: number;
  width: number;
  clearance: number;
  entranceWidth: number;
  vehicles: string[];
  facilities: string[];
  photos: Photo[];
  hourlyPaise: number;
  dailyPaise: number | null;
  monthlyPaise: number | null;
  minMinutes: number;
  maxMinutes: number;
  availability: Availability;
  access: "self_service" | "owner_assisted";
  entryInstructions: string;
  gateInstructions: string;
  restrictions: string;
  autoApprove: boolean;
  permission: boolean;
}

export interface Listing extends ListingInput {
  id: string;
  ownerId: string;
  status: ListingStatus;
  verification: Verification;
  updatedAt: string;
}

export interface Booking {
  id: string;
  listingId: string;
  reference: string;
  customer: { name: string; initials: string; phone?: string; avatar?: string };
  vehicle: { type: string; model: string; plate_masked: string | null };
  startsAt: string;
  endsAt: string;
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  expectedPaise: number;
  bay: number;
  extension?: { endsAt: string };
  cancellation?: { reason: string; details: string };
  /** A paid request (pending_approval): accept or decline by then, or the driver is refunded in full. */
  answerBy?: string | null;
  /** Refunded to the driver, fees included. */
  refundPaise?: number;
  /** Made by a driver in the ParkFee app and kept in step through the owner link (mock mode, see link.ts). */
  linked?: boolean;
  parkingFeePaise?: number;
  checkedInAt?: string | null;
  checkedOutAt?: string | null;
  createdAt?: string;
  review?: { parkingRating: number; ownerRating: number | null; comment: string | null; at: string } | null;
}

export interface Preferences {
  theme: Theme;
  hourlyPaise: number;
  availability: Availability;
  autoApprove: boolean;
  email: boolean;
  push: boolean;
}

export interface Owner {
  id: string;
  role: "owner";
  name: string;
  email: string;
  phone: string;
  bio: string;
  property: string;
  permission: boolean;
  onboarded: boolean;
  verification: Verification;
  preferences: Preferences;
}

export interface Entry {
  id: string;
  bookingId: string;
  reference: string;
  listingId: string;
  description: string;
  at: string;
  grossPaise: number;
  commissionPaise: number;
  refundPaise: number;
  /**
   * pending: the stay isn't over, or is less than PAYOUT_HOLD_HOURS old.
   * available: ready to pay out. in_payout: in a payout request.
   * settled: paid out. reversed: the driver got everything back.
   */
  status: "available" | "pending" | "in_payout" | "settled" | "reversed";
  payoutId?: string | null;
}

export interface Payout {
  id: string;
  amountPaise: number;
  at: string;
  status: "processing" | "settled" | "failed";
  /** The bank transfer's reference (UTR), once paid. */
  reference?: string | null;
  bookings?: number;
}

export interface PayoutSummary {
  eligiblePaise: number;
  /** Earned but not ready yet (the stay is under PAYOUT_HOLD_HOURS old). */
  pendingPaise: number;
  /** In a payout request that hasn't been paid yet. */
  inPayoutPaise?: number;
  paidPaise?: number;
  account?: { label: string; masked: string };
  history: Payout[];
  canRequest: boolean;
  accountManagementUrl?: string;
  /**
   * Payouts are records: ParkFee pays them by bank transfer and marks them
   * paid. Automatic payouts need Razorpay Route and the owner's KYC.
   */
  manual?: boolean;
  commissionBps?: number;
  payoutHoldHours?: number;
}

export interface Notice {
  id: string;
  kind: (typeof notificationKinds)[number];
  title: string;
  description: string;
  at: string;
  read: boolean;
  href?: string;
}

export interface Workspace {
  owner: Owner;
  listings: Listing[];
  bookings: Booking[];
  entries: Entry[];
  notifications: Notice[];
  payout: PayoutSummary;
  /** Mock mode: the last contact with the driver app (lib/owner/link.ts). */
  link?: LinkState;
}

/** A message or issue report a driver sent from the ParkFee app about a booking here. */
export interface LinkNote {
  id: string;
  bookingId: string;
  listingId: string;
  reference: string;
  from: string;
  kind: "message" | "issue";
  category: string | null;
  text: string;
  at: string;
}

export interface LinkState {
  state: "connected" | "offline";
  checkedAt: string;
  epoch: string | null;
  version: number | null;
  notes: LinkNote[];
  /** Listing id -> whether drivers can find it in the ParkFee app right now. */
  visible: Record<string, boolean>;
}

export type BookingAction = "approve" | "reject" | "check_in" | "depart" | "approve_extension" | "reject_extension" | "cancel";
const allowed: Record<BookingAction, BookingStatus[]> = {
  approve: ["pending_approval"], reject: ["pending_approval"], check_in: ["confirmed"],
  depart: ["active"], approve_extension: ["confirmed", "active"], reject_extension: ["confirmed", "active"],
  cancel: ["pending_approval", "payment_pending", "confirmed"],
};

// Mirrors the driver's arrival window. The shared backend applies the same rule
// using server time when it consumes an arrival credential.
export function checkInWindow(booking: Pick<Booking, "startsAt" | "endsAt">) {
  const starts = Date.parse(booking.startsAt);
  return {
    opensAt: starts - 30 * 60_000,
    noShowAt: starts + 10 * 60_000,
    closesAt: Math.min(Date.parse(booking.endsAt), starts + 10 * 60_000),
  };
}

export function canAct(booking: Booking, action: BookingAction, now = Date.now()) {
  if (!allowed[action].includes(booking.status)) return false;
  if (action === "check_in") {
    const { opensAt, closesAt } = checkInWindow(booking);
    return booking.paymentStatus === "paid" && now >= opensAt && now < closesAt;
  }
  return !action.endsWith("_extension") || Boolean(booking.extension);
}

export function displayPlate(value: string | null | undefined) {
  return value && /^(?:[A-Z]{2} )?•••• [A-Z0-9]{1,4}$/.test(value) ? value : "Plate unavailable";
}

export const defaultAvailability = (): Availability => ({
  week: weekdays.map((day, index) => ({ day, enabled: index < 5, opens: "09:00", closes: "18:00", overnight: false })),
  blocks: [], vacation: false, bufferMinutes: 15, noticeMinutes: 30,
});

export const blankListing = (owner: Owner): ListingInput => ({
  title: "", description: "", address: "", area: "", entranceLocation: "", latitude: null, longitude: null,
  propertyType: "", capacity: 1, length: 0, width: 0, clearance: 0, entranceWidth: 0, vehicles: [], facilities: [],
  photos: [], hourlyPaise: owner.preferences.hourlyPaise, dailyPaise: null, monthlyPaise: null, minMinutes: 60, maxMinutes: 720,
  availability: structuredClone(owner.preferences.availability), access: "self_service", entryInstructions: "", gateInstructions: "",
  restrictions: "", autoApprove: owner.preferences.autoApprove, permission: false,
});

export const money = (paise: number) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2,
}).format(paise / 100);

export const zone = "Asia/Kolkata";
const offset = 330 * 60_000;
export const localDate = (value: string | number | Date = Date.now()) =>
  new Date(new Date(value).getTime() + offset).toISOString().slice(0, 10);

export const dateOffset = (day: string, days: number) =>
  new Date(Date.parse(day + "T00:00:00Z") + days * 86_400_000).toISOString().slice(0, 10);

export const atLocal = (day: string, time = "00:00") => new Date(day + "T" + time + ":00+05:30").toISOString();
export const formatDate = (value: string | number, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) =>
  new Intl.DateTimeFormat("en-IN", { ...options, timeZone: zone }).format(new Date(value));
export const formatTime = (value: string | number) => formatDate(value, { hour: "numeric", minute: "2-digit", hour12: true }).toUpperCase();
export const dateLabel = (day: string, options?: Intl.DateTimeFormatOptions) => formatDate(atLocal(day), options);
export const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(part => part.charAt(0)).join("").toUpperCase();
export const elapsedMinutes = (start: string, end: string) => Math.round((Date.parse(end) - Date.parse(start)) / 60_000);
export function durationLabel(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return [hours ? hours + "h" : "", remainder || !hours ? remainder + "m" : ""].filter(Boolean).join(" ");
}

export function weekStart(day: string) {
  const index = new Date(day + "T00:00:00Z").getUTCDay();
  return dateOffset(day, -((index + 6) % 7));
}

export function monthOffset(day: string, amount: number) {
  const date = new Date(day.slice(0, 7) + "-01T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + amount);
  return date.toISOString().slice(0, 10);
}

export function entriesBetween(entries: Entry[], from: string, to: string) {
  return entries.filter(entry => localDate(entry.at) >= from && localDate(entry.at) <= to);
}

export const net = (entry: Entry) => entry.grossPaise - entry.commissionPaise - entry.refundPaise;

/**
 * ParkFee's commission on the parking fee, in basis points. A copy of
 * COMMISSION_BPS in shared/lib/commission.ts at the repository root (this app
 * is its own package); shared/tests/unit/commission.test.ts fails if they differ.
 */
export const COMMISSION_BPS = 1500;
/** Earnings are ready to pay out this long after the stay ends (platform_config.payout_hold_hours). */
export const PAYOUT_HOLD_HOURS = 24;
/** ParkFee's commission on a parking fee, rounded to the paisa. */
export const commissionOf = (feePaise: number) => Math.round((feePaise * COMMISSION_BPS) / 10_000);
/** What the owner keeps from a parking fee. */
export const takeHome = (feePaise: number) => feePaise - commissionOf(feePaise);
/** The parking fee behind a take-home amount (for bookings that only carry what the owner earns). */
export const feeFromTakeHome = (paise: number) => Math.round((paise * 10_000) / (10_000 - COMMISSION_BPS));

/** Bookings that earn the owner money once paid. */
const earning = new Set<BookingStatus>(["confirmed", "active", "completed", "no_show", "disputed"]);
const holdMs = PAYOUT_HOLD_HOURS * 3_600_000;

/**
 * The booking's ledger entry, kept in step with the booking (the shared
 * backend does the same with host_earnings). Pay first: an entry appears once
 * a paid booking is confirmed, ready to pay out PAYOUT_HOLD_HOURS after the
 * stay. A partial refund (a late driver cancellation) comes off the fee; a
 * full refund reverses the entry. Entries already in a payout or paid out are
 * left alone. Returns the entry (new ones aren't added to `entries`).
 */
export function ledgerFor(entries: Entry[], booking: Booking, now = Date.now()): Entry | null {
  const existing = entries.find(entry => entry.bookingId === booking.id);
  if (existing && (existing.status === "in_payout" || existing.status === "settled")) return existing;
  const fee = booking.parkingFeePaise ?? feeFromTakeHome(booking.expectedPaise);
  const paid = booking.paymentStatus !== "unpaid";
  const refunded = booking.refundPaise ?? (booking.paymentStatus === "refunded" || booking.paymentStatus === "refund_pending" ? fee : 0);
  const kept = !paid ? 0 : earning.has(booking.status) ? fee : booking.status === "cancelled" ? Math.max(0, fee - refunded) : 0;
  if (!existing && kept === 0) return null;
  const ends = booking.checkedOutAt ?? booking.endsAt;
  const entry: Entry = existing ?? {
    id: "earn-" + booking.id, bookingId: booking.id, reference: booking.reference, listingId: booking.listingId,
    description: booking.linked ? "Parking booking (ParkFee app)" : "Parking booking", at: ends, grossPaise: fee, commissionPaise: 0, refundPaise: 0, status: "pending",
  };
  entry.at = ends;
  entry.grossPaise = fee;
  entry.refundPaise = fee - kept;
  entry.commissionPaise = commissionOf(kept);
  const over = ["completed", "no_show", "cancelled"].includes(booking.status);
  entry.status = kept === 0 ? "reversed" : over && Date.parse(ends) + holdMs <= now ? "available" : "pending";
  return entry;
}

/** Brings every booking's entry and the balance lines up to date. */
export function refreshLedger(state: Workspace, now = Date.now()) {
  for (const booking of state.bookings) {
    const entry = ledgerFor(state.entries, booking, now);
    if (entry && !state.entries.includes(entry)) state.entries.unshift(entry);
  }
  const totals = payoutTotals(state.entries);
  const open = state.payout.history.some(item => item.status === "processing");
  Object.assign(state.payout, totals, {
    canRequest: Boolean(state.payout.account) && totals.eligiblePaise > 0 && !open,
    manual: true, commissionBps: COMMISSION_BPS, payoutHoldHours: PAYOUT_HOLD_HOURS,
  });
  return state;
}

/** The balance lines, from the entries. */
export function payoutTotals(entries: Entry[]) {
  const sum = (status: Entry["status"]) => totalNet(entries.filter(entry => entry.status === status));
  return { eligiblePaise: sum("available"), pendingPaise: sum("pending"), inPayoutPaise: sum("in_payout"), paidPaise: sum("settled") };
}
export const totalNet = (entries: Entry[]) => entries.reduce((sum, entry) => sum + net(entry), 0);
export const overlaps = (aStart: string, aEnd: string, bStart: string, bEnd: string) =>
  Date.parse(aStart) < Date.parse(bEnd) && Date.parse(bStart) < Date.parse(aEnd);
export const reserved = (booking: Booking) => ["confirmed", "active"].includes(booking.status);

export function validateAvailability(availability: Availability) {
  if (availability.week.length !== 7 || new Set(availability.week.map(day => day.day)).size !== 7) throw new Error("Include each weekday once.");
  for (const day of availability.week.filter(day => day.enabled)) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(day.opens) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(day.closes)) throw new Error("Enter both times for " + day.day + ".");
    if ((!day.overnight && day.opens >= day.closes) || (day.overnight && day.opens < day.closes)) {
      throw new Error("Check the opening and closing times for " + day.day + ".");
    }
  }
  if (availability.blocks.some(block => !(Date.parse(block.startsAt) < Date.parse(block.endsAt)))) throw new Error("A blocked period must end after it begins.");
  if (![availability.noticeMinutes, availability.bufferMinutes].every(value => Number.isInteger(value) && value >= 0 && value <= 10080)) {
    throw new Error("Enter a notice and buffer from 0 to 10,080 minutes.");
  }
}

export function assertListingChange(listing: Listing, input: ListingInput, bookings: Booking[]) {
  const current = bookings.filter(booking => booking.listingId === listing.id && reserved(booking));
  if (current.some(booking => booking.bay > input.capacity)) throw new Error("A confirmed booking uses a bay that would be removed.");
  if (current.length) {
    const changedLocation = input.address !== listing.address || input.latitude !== listing.latitude || input.longitude !== listing.longitude;
    const smallerSpace = input.length < listing.length || input.width < listing.width || input.clearance < listing.clearance || input.entranceWidth < listing.entranceWidth;
    const removedVehicle = current.some(booking => listing.vehicles.includes(booking.vehicle.type) && !input.vehicles.includes(booking.vehicle.type));
    if (changedLocation || smallerSpace || removedVehicle) throw new Error("Complete the confirmed bookings before changing the location or reducing vehicle access.");
  }
  for (const block of input.availability.blocks) {
    if (current.some(booking => overlaps(block.startsAt, block.endsAt, booking.startsAt, booking.endsAt))) {
      throw new Error("This block overlaps an existing reservation. Choose a different time.");
    }
  }
}

/** One point per day. Ranges longer than maxPoints days are grouped, and each group is labelled with its first and last day. */
export function chartDays(entries: Entry[], from: string, to: string, maxPoints = 31) {
  const days = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1);
  const buckets = Math.min(days, maxPoints);
  return Array.from({ length: buckets }, (_, index) => {
    const start = dateOffset(from, Math.floor(index * days / buckets));
    const end = dateOffset(from, Math.floor((index + 1) * days / buckets) - 1);
    const label = start === end ? dateLabel(start, days <= 7 ? { weekday: "short" } : undefined)
      : start.slice(0, 7) === end.slice(0, 7) ? Number(start.slice(8)) + "–" + dateLabel(end) : dateLabel(start) + " – " + dateLabel(end);
    return { label, amount: totalNet(entriesBetween(entries, start, end)) };
  });
}

/** "Mon–Fri 9:00–18:00 · Sat 10:00–14:00": consecutive days with the same hours are grouped. */
export function hoursSummary(week: Weekday[]) {
  const groups: { first: string; last: string; hours: string }[] = [];
  for (const day of week) {
    if (!day.enabled) continue;
    const hours = day.opens + "–" + day.closes + (day.overnight ? " (overnight)" : "");
    const previous = groups.at(-1);
    const follows = previous && weekdays.indexOf(previous.last as Weekday["day"]) === weekdays.indexOf(day.day) - 1;
    if (previous && follows && previous.hours === hours) previous.last = day.day;
    else groups.push({ first: day.day, last: day.day, hours });
  }
  return groups.map(group => (group.first === group.last ? group.first : group.first + "–" + group.last) + " " + group.hours).join(" · ") || "Closed every day";
}

export function availableWindows(day: string, week: Weekday[]) {
  const index = (new Date(day + "T00:00:00Z").getUTCDay() + 6) % 7;
  const today = week.find(value => value.day === weekdays[index]);
  const yesterday = week.find(value => value.day === weekdays[(index + 6) % 7]);
  const intervals: { start: string; end: string; label: string }[] = [];
  if (yesterday?.enabled && yesterday.overnight && yesterday.closes !== "00:00") intervals.push({ start: atLocal(day), end: atLocal(day, yesterday.closes), label: "Overnight from " + yesterday.day });
  if (today?.enabled) intervals.push({ start: atLocal(day, today.opens), end: today.overnight ? atLocal(dateOffset(day, 1)) : atLocal(day, today.closes), label: "Recurring availability" });
  return intervals;
}

export const bookingLabels: Record<BookingStatus, string> = {
  pending_approval: "Needs approval", payment_pending: "Awaiting payment", confirmed: "Confirmed",
  active: "Parked", completed: "Completed", cancelled: "Cancelled", expired: "Expired", no_show: "No show", disputed: "Disputed",
};

export const listingLabels: Record<ListingStatus, string> = {
  draft: "Draft", pending: "In review", live: "Available", paused: "Paused", archived: "Archived",
};
