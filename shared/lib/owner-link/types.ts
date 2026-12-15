/**
 * Wire format of the owner link: the mock-mode bridge between Host mode
 * (/host, frontend/host) and the driver side, which keep their demo data in
 * the browser. Field names on the owner side follow the host workspace's
 * types (shared/owner/domain.ts); the driver side follows shared/driver/types.ts.
 * Described for people in docs/owner-link.md.
 */
import type { BookingStatus, CashStatus, VehicleType } from "@shared/driver/types";
import type { MockListing } from "@shared/mock/fixtures";

/* ----------------------------- host workspace -> link ----------------------------- */

export type OwnerListingStatus = "draft" | "pending" | "live" | "paused" | "archived";
export type OwnerVerification = "unsubmitted" | "pending" | "approved" | "rejected";
export type OwnerPhotoCategory = "Parking space" | "Entrance" | "Access route" | "Additional";

export interface OwnerWeekday {
  day: "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun";
  enabled: boolean;
  opens: string;
  closes: string;
  overnight: boolean;
}

/** The host workspace's Listing, with photo URLs the driver app can load (data: or absolute https/http). */
export interface OwnerListing {
  id: string;
  ownerId: string;
  status: OwnerListingStatus;
  verification: OwnerVerification;
  updatedAt: string;
  title: string;
  description: string;
  address: string;
  area: string;
  entranceLocation: string;
  latitude: number | null;
  longitude: number | null;
  propertyType: string;
  capacity: number;
  /** Metres, as the host workspace stores them. */
  length: number;
  width: number;
  clearance: number;
  entranceWidth: number;
  vehicles: string[];
  facilities: string[];
  photos: { id: string; url: string; category: OwnerPhotoCategory }[];
  hourlyPaise: number;
  dailyPaise: number | null;
  monthlyPaise: number | null;
  minMinutes: number;
  maxMinutes: number;
  availability: {
    week: OwnerWeekday[];
    blocks: { id: string; startsAt: string; endsAt: string }[];
    vacation: boolean;
    bufferMinutes: number;
    noticeMinutes: number;
  };
  access: "self_service" | "owner_assisted";
  entryInstructions: string;
  gateInstructions: string;
  restrictions: string;
  autoApprove: boolean;
}

export interface OwnerProfile {
  id: string;
  name: string;
  bio: string;
  verification: OwnerVerification;
}

/** Bays the owner's own bookings (made outside the driver app) already hold. */
export interface OwnerReservation {
  bookingId: string;
  listingId: string;
  bay: number;
  startsAt: string;
  endsAt: string;
}

export interface OwnerPublish {
  owner: OwnerProfile;
  /** Every listing except drafts; the link decides what drivers see. */
  listings: OwnerListing[];
  reserved: OwnerReservation[];
}

/* ----------------------------- driver app -> link ---------------------------- */

/** A driver's booking on an host space. The plate is masked before it leaves the browser. */
export interface DriverBookingPush {
  id: string;
  reference: string;
  listing_id: string;
  driver_name: string;
  vehicle: { type: VehicleType; make: string | null; model: string | null; plate_masked: string | null };
  starts_at: string;
  ends_at: string;
  status: BookingStatus;
  /** pending_approval: when the owner must answer by. */
  hold_expires_at?: string | null;
  parking_fee_paise: number;
  total_paise: number;
  /** Cash on arrival: what the driver hands the owner (parking, extensions, overstay) and whether the owner confirmed it. */
  cash_paise: number;
  cash_status: CashStatus;
  cash_received_at: string | null;
  cash_reported_at: string | null;
  checked_in_at: string | null;
  checked_out_at: string | null;
  /** The check-in code and QR text, so the link can check what the owner types or scans. Never sent to the host workspace. */
  otp: string;
  qr_payload: string;
  created_at: string;
  review: { parking_rating: number; owner_rating: number | null; comment: string | null; created_at: string } | null;
  /** The last owner event this booking already reflects (see OwnerEvent.seq), and the link run it came from. */
  link_epoch: string | null;
  link_seq: number;
}

export interface DriverPush {
  driver: { id: string; name: string };
  bookings: DriverBookingPush[];
}

export interface DriverNote {
  driver: { id: string; name: string };
  booking_id: string;
  kind: "message" | "issue";
  text: string;
  category?: string | null;
}

/* ------------------------------- link -> apps -------------------------------- */

export type OwnerAction = "approve" | "reject" | "check_in" | "depart" | "cancel" | "cash_received" | "cash_not_received";

/** Something the owner did to a driver's booking, for the driver app to apply. */
export interface OwnerEvent {
  seq: number;
  booking_id: string;
  action: OwnerAction;
  reason: string | null;
  at: string;
}

export interface DriverView {
  epoch: string;
  version: number;
  /** Host spaces in the driver app's listing shape, including paused ones (bookable: false). */
  listings: MockListing[];
  events: OwnerEvent[];
}

/** A driver's booking as the host workspace shows it (the host workspace's Booking type, plus link fields). */
export interface OwnerBookingView {
  id: string;
  listingId: string;
  reference: string;
  customer: { name: string; initials: string };
  vehicle: { type: string; model: string; plate_masked: string | null };
  startsAt: string;
  endsAt: string;
  status: BookingStatus;
  /** The cash the driver hands the owner on arrival: all of it is the owner's (ParkFee takes nothing). */
  expectedPaise: number;
  cash: { amountPaise: number; status: CashStatus; receivedAt: string | null; reportedAt: string | null };
  bay: number;
  /** While a request waits for the owner: accept or decline by then, or it expires. */
  answerBy: string | null;
  cancellation?: { reason: string; details: string };
  linked: true;
  parkingFeePaise: number;
  checkedInAt: string | null;
  checkedOutAt: string | null;
  createdAt: string;
  review: { parkingRating: number; ownerRating: number | null; comment: string | null; at: string } | null;
}

export interface OwnerNoteView {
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

export interface OwnerView {
  epoch: string;
  version: number;
  bookings: OwnerBookingView[];
  notes: OwnerNoteView[];
  /** Listings the link holds for this owner and whether drivers can find them. */
  listings: { id: string; visibleToDrivers: boolean }[];
}
