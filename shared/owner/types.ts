/**
 * The owner API in shared mode (/api/owner/*, docs/owner-answer-and-payouts.md).
 * Field names follow the owner app's own types (apps/parkfee-owner/lib/owner/
 * domain.ts: Booking, Entry, Payout, PayoutSummary) so it can read them as
 * they are; the driver app's host pages read the same shapes. Money is
 * integer paise, instants ISO 8601.
 */
import type { BookingStatus } from "@shared/driver/types";

export type OwnerPaymentStatus = "unpaid" | "paid" | "refund_pending" | "refunded";

/** A driver's booking on one of the owner's spaces. The plate is always masked. */
export interface OwnerBooking {
  id: string;
  listingId: string;
  listingTitle: string;
  reference: string;
  customer: { name: string; initials: string };
  vehicle: { type: string; model: string; plate_masked: string | null };
  startsAt: string;
  endsAt: string;
  status: BookingStatus;
  paymentStatus: OwnerPaymentStatus;
  /** What the owner earns: the parking fee minus ParkFee's commission. */
  expectedPaise: number;
  parkingFeePaise: number;
  bay: number;
  /** While a paid request waits for the owner: accept or decline by then, or the driver is refunded. */
  answerBy: string | null;
  /** Refunded to the driver so far (fees included). */
  refundPaise: number;
  cancellation?: { reason: string; details: string };
  checkedInAt: string | null;
  checkedOutAt: string | null;
  createdAt: string;
}

/**
 * One line of the owner's earnings ledger (a host_earnings row):
 *   pending    the booking hasn't ended (or ended less than a day ago)
 *   available  ready to pay out
 *   in_payout  in a payout request ParkFee hasn't paid yet
 *   settled    paid out
 *   reversed   cancelled and refunded, nothing earned
 */
export type OwnerEntryStatus = "pending" | "available" | "in_payout" | "settled" | "reversed";

export interface OwnerEntry {
  id: string;
  bookingId: string;
  reference: string;
  listingId: string;
  listingTitle: string;
  customerName: string;
  description: string;
  /** When the booking ends. */
  at: string;
  /** Parking fee the owner's share is worked out from. */
  grossPaise: number;
  commissionPaise: number;
  /** Parking fee refunded to the driver. Net = gross - commission - refund. */
  refundPaise: number;
  status: OwnerEntryStatus;
  payoutId: string | null;
}

/** A payout record. ParkFee pays it by hand until Razorpay Route is set up. */
export interface OwnerPayout {
  id: string;
  amountPaise: number;
  at: string;
  status: "processing" | "settled" | "failed";
  /** Bank reference ParkFee recorded when it paid. */
  reference: string | null;
  bookings: number;
}

export interface OwnerPayoutSummary {
  eligiblePaise: number;
  /** Earned on bookings that haven't ended (or ended less than payoutHoldHours ago). */
  pendingPaise: number;
  /** Asked for and not paid yet. */
  inPayoutPaise: number;
  paidPaise: number;
  account?: { label: string; masked: string };
  history: OwnerPayout[];
  canRequest: boolean;
  /** True: a payout is a record ParkFee pays by hand; no money moves automatically yet. */
  manual: boolean;
  commissionBps: number;
  payoutHoldHours: number;
}

export interface OwnerEarnings {
  entries: OwnerEntry[];
  payout: OwnerPayoutSummary;
}

/* ------------------------- spaces, profile, workspace ------------------------- */

export const OWNER_WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export type OwnerWeekdayName = (typeof OWNER_WEEKDAYS)[number];

/** One day of the weekly hours. Overnight: closes the next day (closes <= opens; equal means 24 hours). */
export interface OwnerWeekday {
  day: OwnerWeekdayName;
  enabled: boolean;
  opens: string;
  closes: string;
  overnight: boolean;
}

export interface OwnerAvailability {
  week: OwnerWeekday[];
  blocks: { id: string; startsAt: string; endsAt: string }[];
  /** The owner's vacation mode: it applies to all of their spaces. */
  vacation: boolean;
  bufferMinutes: number;
  noticeMinutes: number;
}

export type OwnerPhotoCategory = "Parking space" | "Entrance" | "Access route" | "Additional";
export interface OwnerPhoto {
  id: string;
  url: string;
  category: OwnerPhotoCategory;
  /** Path in the listing-photos bucket: <owner id>/... */
  storagePath?: string;
}

/** What the owner app's listing form edits. Sizes in metres, money in paise. */
export interface OwnerListingInput {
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
  photos: OwnerPhoto[];
  hourlyPaise: number;
  dailyPaise: number | null;
  monthlyPaise: number | null;
  minMinutes: number;
  maxMinutes: number;
  availability: OwnerAvailability;
  access: "self_service" | "owner_assisted";
  entryInstructions: string;
  gateInstructions: string;
  restrictions: string;
  autoApprove: boolean;
  permission: boolean;
}

export type OwnerVerification = "unsubmitted" | "pending" | "approved" | "rejected";
export type OwnerListingStatus = "draft" | "pending" | "live" | "paused" | "archived";

export interface OwnerListing extends OwnerListingInput {
  id: string;
  ownerId: string;
  status: OwnerListingStatus;
  verification: OwnerVerification;
  updatedAt: string;
  /** Why ParkFee sent it back, when it was not approved. */
  rejectionReason?: string | null;
}

export interface OwnerPreferences {
  theme: "light" | "dark" | "system";
  hourlyPaise: number;
  availability: OwnerAvailability;
  autoApprove: boolean;
  email: boolean;
  push: boolean;
}

export interface OwnerProfile {
  id: string;
  role: "owner";
  name: string;
  email: string;
  phone: string;
  bio: string;
  property: string;
  permission: boolean;
  onboarded: boolean;
  verification: OwnerVerification;
  preferences: OwnerPreferences;
}

export type OwnerNoticeKind =
  | "new_booking" | "approval" | "arrival" | "starting" | "ending" | "extension" | "cancellation"
  | "overstay" | "payment" | "payout" | "verification" | "review" | "message";

export interface OwnerNotice {
  id: string;
  kind: OwnerNoticeKind;
  title: string;
  description: string;
  at: string;
  read: boolean;
  href?: string;
}

/** GET /api/owner/workspace: everything the owner app shows, in one call. */
export interface OwnerWorkspace {
  owner: OwnerProfile;
  listings: OwnerListing[];
  bookings: OwnerBooking[];
  entries: OwnerEntry[];
  notifications: OwnerNotice[];
  payout: OwnerPayoutSummary;
}
