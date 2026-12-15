/**
 * The owner API in shared mode (/api/owner/*, docs/owner-api.md). Field names
 * follow the host workspace's types (shared/owner/domain.ts: Booking, Entry)
 * so the /host screens read them as they are. Money is integer paise,
 * instants ISO 8601. Drivers pay owners in cash on arrival
 * (docs/cash-payments.md): ParkFee takes no payment and no commission.
 */
import type { BookingStatus, CashStatus } from "@shared/driver/types";

/** Cash on arrival, as the owner sees it. */
export interface OwnerCash {
  /** What the driver hands over: parking charges, extensions and any overstay. All of it is the owner's. */
  amountPaise: number;
  /** due: collect it when the driver arrives. received: you confirmed it. not_received: you reported it; ParkFee follows up. none: nothing owed. */
  status: CashStatus;
  receivedAt: string | null;
  reportedAt: string | null;
}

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
  /** What the owner collects in cash (the same as cash.amountPaise). */
  expectedPaise: number;
  cash: OwnerCash;
  parkingFeePaise: number;
  bay: number;
  /** While a request waits for the owner: accept or decline by then, or it expires. */
  answerBy: string | null;
  cancellation?: { reason: string; details: string };
  checkedInAt: string | null;
  checkedOutAt: string | null;
  createdAt: string;
}

/**
 * One line of the owner's cash ledger: a booking where cash is owed or was
 * collected. Built from the bookings (domain.ts cashEntries), so the API and
 * the mock agree.
 */
export interface OwnerEntry {
  id: string;
  bookingId: string;
  reference: string;
  listingId: string;
  description: string;
  /** When it was collected, else when the driver arrived, else the start. */
  at: string;
  amountPaise: number;
  status: "due" | "received" | "not_received";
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

/** What the host workspace's listing form edits. Sizes in metres, money in paise. */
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
  | "overstay" | "cash" | "verification" | "review" | "message";

export interface OwnerNotice {
  id: string;
  kind: OwnerNoticeKind;
  title: string;
  description: string;
  at: string;
  read: boolean;
  href?: string;
}

/** GET /api/owner/workspace: everything the host workspace shows, in one call. */
export interface OwnerWorkspace {
  owner: OwnerProfile;
  listings: OwnerListing[];
  bookings: OwnerBooking[];
  entries: OwnerEntry[];
  notifications: OwnerNotice[];
}
