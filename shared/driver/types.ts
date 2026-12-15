/**
 * Shared driver-app domain types. These mirror the API contract in
 * docs/driver-api-contract.md so the app and the shared backend speak
 * the same language:
 * - ids are UUID strings
 * - money is integer paise (₹1 = 100 paise)
 * - instants are ISO 8601 strings with an offset (shown in Asia/Kolkata)
 */

export type UUID = string;
export type ISODateTime = string;
export type Paise = number;

/** Shared role names. The frontend never treats a role as proof of anything. */
export type Role = "driver" | "owner" | "admin";

export const VEHICLE_TYPES = ["two_wheeler", "hatchback", "sedan", "suv", "other"] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];

/** Exact booking status values, the same for drivers, hosts and the backend. */
export const BOOKING_STATUSES = [
  "pending_approval",
  "confirmed",
  "active",
  "completed",
  "cancelled",
  "expired",
  "no_show",
  "disputed",
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/**
 * Cash on arrival: nothing is paid in the app. The driver hands the owner the
 * amount in cash at the space, and the owner marks it received.
 *   due           pay on arrival (or, once checked in, now)
 *   received      the owner confirmed they were paid
 *   not_received  the owner says they weren't paid; ParkFee follows it up (admin dispute)
 *   none          nothing to pay: the booking was declined, cancelled, expired or missed
 */
export const CASH_STATUSES = ["due", "received", "not_received", "none"] as const;
export type CashStatus = (typeof CASH_STATUSES)[number];

export interface BookingCash {
  /** What to hand the owner: the parking charges, plus extensions and any overstay. */
  amount_paise: Paise;
  status: CashStatus;
  /** When the owner marked it received. */
  received_at: ISODateTime | null;
  /** When the owner reported it not received. */
  reported_at: ISODateTime | null;
}

export type AccessMethod = "open_access" | "host_assisted" | "security_assisted";
export type CheckInMethod = "otp" | "qr" | "self";
export type CancellationPolicyKey = "flexible" | "moderate" | "strict";
export type Facility = "cctv" | "security_guard" | "lighting" | "ev_charging" | "covered" | "gated" | "independent_access" | "water_tap";

export interface LatLng { lat: number; lng: number }

export interface Photo {
  id: UUID;
  url: string;
  alt: string;
  kind: "space" | "entrance" | "access_route" | "other";
  /** Credit for a freely licensed photo (demo data uses Wikimedia Commons). */
  credit?: { author: string; licence: string; licence_url?: string; source_url: string };
}

export interface User {
  id: UUID;
  email: string;
  full_name: string | null;
  phone: string | null;
  avatar_url: string | null;
  /** Set by the backend when the driver finished onboarding. */
  onboarded_at: ISODateTime | null;
  created_at: ISODateTime;
  /** Granted by the backend (never by signup). The admin space shows for "admin". */
  roles?: ("driver" | "host" | "admin")[];
}

export interface Session {
  user: User;
  /** Opaque access token for the shared backend (Supabase JWT). Never a role claim the UI trusts. */
  access_token: string | null;
  expires_at: ISODateTime | null;
  provider: "mock" | "supabase";
}

export interface Vehicle {
  id: UUID;
  type: VehicleType;
  registration_number: string;
  make: string | null;
  model: string | null;
  colour: string | null;
  fuel: "petrol" | "diesel" | "cng" | "electric" | "hybrid" | null;
  /** Outer size in cm, for the "does it fit this slot" check. Optional: prefilled from the model catalog. */
  length_cm?: number | null;
  width_cm?: number | null;
  height_cm?: number | null;
  is_default: boolean;
  created_at: ISODateTime;
}
export type VehicleInput = Omit<Vehicle, "id" | "created_at">;

export interface Place {
  id: string;
  name: string;
  secondary: string | null;
  category: PlaceCategory;
  location: LatLng;
  /** "google": Google Places; "osm": OpenStreetMap via Photon; "offline": the built-in Bengaluru list. */
  source: "google" | "osm" | "offline";
}
export type PlaceCategory = "restaurant" | "office" | "hospital" | "metro" | "shopping" | "address" | "landmark" | "area";

export interface SearchQuery {
  destination: { name: string; location: LatLng };
  starts_at: ISODateTime;
  ends_at: ISODateTime;
  vehicle_type?: VehicleType;
  radius_m?: number;
}

export interface SearchFilters {
  max_hourly_paise?: number;
  max_distance_m?: number;
  covered?: boolean;
  cctv?: boolean;
  vehicle_type?: VehicleType;
  available_now?: boolean;
  verified?: boolean;
}
export type SortKey = "recommended" | "distance" | "price" | "rating";

export type Availability = "available" | "limited" | "unavailable";

/** What a search result card shows. Never contains the exact address. */
export interface ParkingSummary {
  id: UUID;
  title: string;
  /** Neighbourhood-level location, e.g. "JP Nagar 6th Phase". */
  approx_area: string;
  /** Snapped to a ~150 m grid by the backend. */
  approx_location: LatLng;
  cover_photo: Photo;
  hourly_paise: Paise;
  rating: number | null;
  review_count: number;
  vehicle_types: VehicleType[];
  covered: boolean;
  cctv: boolean;
  verified: boolean;
  ev_charging: boolean;
  instant_book: boolean;
  /** Set when results are for a destination. */
  distance_m: number | null;
  walk_minutes: number | null;
  /** For the requested interval (or right now when no interval was given). */
  availability: Availability;
  available_now: boolean;
  /** Parking fee for the requested interval, when one was given. */
  estimate_paise: Paise | null;
  /** Bays on the site. */
  spaces_count: number;
  is_mock: boolean;
}

export interface OwnerPublic {
  id: UUID;
  first_name: string;
  avatar_url: string | null;
  joined_at: ISODateTime;
  verified: boolean;
  response_time_minutes: number | null;
  rating: number | null;
}

export interface CancellationPolicy {
  key: CancellationPolicyKey;
  title: string;
  summary: string;
  /** Hours before start for a full refund. */
  full_refund_hours: number;
  /** Percentage refunded after that, until start. */
  late_refund_percent: number;
}

export interface Review {
  id: UUID;
  booking_id: UUID | null;
  author_name: string;
  parking_rating: number;
  owner_rating: number | null;
  comment: string | null;
  created_at: ISODateTime;
}

export interface WeeklyWindow { weekday: number; start: string; end: string }

/** One bay on the site, as the owner listed it. */
export interface SiteSpace {
  id: string;
  label: string;
  length_cm: number;
  width_cm: number;
  height_cm: number | null;
  covered: boolean;
  vehicle_types: VehicleType[];
}

/** How the site is laid out and what the owner asks drivers to agree to. */
export interface SiteInfo {
  spaces: SiteSpace[];
  /** e.g. "Single driveway bay in front of the house, gate on the street side". */
  layout: string;
  /** Owner's terms the driver must accept before booking. */
  terms: string[];
  /** Changes whenever the terms change; the booking records which version was accepted. */
  terms_version: string;
}

export interface ParkingDetails extends ParkingSummary {
  description: string;
  photos: Photo[];
  owner: OwnerPublic;
  dimensions: { length_cm: number; width_cm: number; height_cm: number | null };
  entrance: { width_cm: number; height_cm: number | null };
  facilities: Facility[];
  house_rules: string[];
  cancellation_policy: CancellationPolicy;
  access_method: AccessMethod;
  check_in_method: CheckInMethod;
  min_minutes: number;
  max_minutes: number;
  buffer_minutes: number;
  /** Weekly opening hours in Bengaluru time. */
  hours: WeeklyWindow[];
  reviews: Review[];
  site: SiteInfo;
}

/** `held`: another driver is paying for it right now (live, from the rush line); it frees up if they don't pay. */
export type SlotState = "available" | "unavailable" | "booked" | "held";
export interface Slot { starts_at: ISODateTime; ends_at: ISODateTime; state: SlotState }
export interface DayAvailability {
  parking_id: UUID;
  date: string; // YYYY-MM-DD in Asia/Kolkata
  slot_minutes: number;
  slots: Slot[];
  server_now: ISODateTime;
}

export interface PriceLine { label: string; paise: Paise }
/** The price of a stay. ParkFee adds no fee: the driver pays the owner the parking charges in cash. */
export interface Quote {
  parking_id: UUID;
  starts_at: ISODateTime;
  ends_at: ISODateTime;
  minutes: number;
  parking_fee_paise: Paise;
  /** Same as parking_fee_paise: there are no other charges. */
  total_paise: Paise;
  lines: PriceLine[];
  /** "estimate" when computed in the browser; "backend" when the shared API priced it. */
  source: "estimate" | "backend" | "mock";
}

/** Revealed only once a booking is confirmed for this driver. */
export interface BookingAccess {
  address: string;
  location: LatLng;
  entrance_photo: Photo | null;
  instructions: string;
  check_in_method: CheckInMethod;
  /** 6-digit code the owner or guard checks; null for self check-in. */
  otp: string | null;
  /** Opaque payload encoded in the QR code. */
  qr_payload: string | null;
}

export interface BookingExtension {
  id: UUID;
  previous_ends_at: ISODateTime;
  new_ends_at: ISODateTime;
  amount_paise: Paise;
  created_at: ISODateTime;
}

export interface Booking {
  id: UUID;
  reference: string;
  status: BookingStatus;
  parking: Pick<ParkingSummary, "id" | "title" | "approx_area" | "approx_location" | "cover_photo" | "is_mock">;
  owner: Pick<OwnerPublic, "id" | "first_name" | "avatar_url">;
  vehicle: Pick<Vehicle, "id" | "type" | "registration_number" | "make" | "model" | "colour">;
  starts_at: ISODateTime;
  ends_at: ISODateTime;
  checked_in_at: ISODateTime | null;
  checked_out_at: ISODateTime | null;
  /** pending_approval: when the owner must answer by. No answer by then and the request expires. */
  hold_expires_at: ISODateTime | null;
  /** A request-to-book space: the owner accepts (confirmed) or declines (cancelled). */
  needs_approval?: boolean;
  /** Who cancelled, once status is cancelled. "owner" means the owner declined or cancelled. */
  cancelled_by?: "driver" | "owner" | "admin" | "system" | null;
  parking_fee_paise: Paise;
  /** The booked time's price (the parking charges; no fees). */
  total_paise: Paise;
  /** Added at check-out (overstay). */
  additional_charges: PriceLine[];
  /** Cash on arrival: what to hand the owner, and whether they've confirmed it. */
  cash: BookingCash;
  cancellation_policy: CancellationPolicy;
  access_method: AccessMethod;
  access: BookingAccess | null;
  extensions: BookingExtension[];
  reviewed: boolean;
  /** Latest check-in time: start + 10 min. After it the booking becomes no_show and the slot goes to the waiting queue. */
  check_in_deadline: ISODateTime;
  /** What the owner sees about the driver: masked. */
  driver_details: DriverDetailsPublic | null;
  terms_version: string | null;
  created_at: ISODateTime;
  /** Server clock when this object was produced, for countdowns. */
  server_now: ISODateTime;
}

export interface CheckoutSummary {
  booking: Booking;
  actual_minutes: number;
  additional_charges: PriceLine[];
  final_amount_paise: Paise;
}

export interface Notification {
  id: UUID;
  kind: "booking" | "cash" | "reminder" | "system";
  title: string;
  body: string;
  href: string | null;
  read_at: ISODateTime | null;
  created_at: ISODateTime;
}

export interface NotificationPrefs {
  push: boolean;
  email: boolean;
  sms: boolean;
  reminders: boolean;
  marketing: boolean;
}

export interface IssueReport {
  booking_id: UUID;
  category: "access" | "space_taken" | "safety" | "payment" | "damage" | "other";
  message: string;
}

/* ------------------------- driver identity ------------------------------ */
export const ID_TYPES = ["aadhaar", "pan", "passport", "voter_id"] as const;
export type IdType = (typeof ID_TYPES)[number];

/** What the driver types. The ID number is cut to its last 4 digits before it is stored. */
export interface DriverDetailsInput {
  licence_number: string;
  id_type: IdType;
  id_number: string;
}
/** What is stored and shown back. Never the full ID number. */
export interface DriverDetails {
  licence_number: string;
  id_type: IdType;
  id_last4: string;
  updated_at: ISODateTime;
}
/** What an owner sees on a booking. */
export interface DriverDetailsPublic {
  licence_masked: string;
  id_type: IdType;
  id_last4: string;
}

/* ---------------------------- waiting queue ----------------------------- */
export type WaitlistStatus = "waiting" | "offered" | "accepted" | "expired" | "left";
export interface WaitlistEntry {
  id: UUID;
  parking: Pick<ParkingSummary, "id" | "title" | "approx_area" | "cover_photo" | "is_mock">;
  vehicle_id: UUID;
  starts_at: ISODateTime;
  ends_at: ISODateTime;
  status: WaitlistStatus;
  /** 1 = next in line. */
  position: number;
  /** While offered: accept before this or it passes to the next driver. */
  offer_expires_at: ISODateTime | null;
  booking_id: UUID | null;
  created_at: ISODateTime;
}
