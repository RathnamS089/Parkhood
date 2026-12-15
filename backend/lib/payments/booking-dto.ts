/**
 * Maps public.driver_booking_json() rows to the driver app's Booking shape
 * (shared/driver/types.ts, docs/driver-api-contract.md).
 */
import { RULES } from "@shared/driver/config";
import { POLICIES } from "@shared/driver/lib/labels";
import type { Booking, BookingStatus, CancellationPolicyKey, CheckInMethod, PaymentStatus, Photo, VehicleType } from "@shared/driver/types";
import { checkInOtp, checkInQr } from "@backend/lib/bookings/access-codes";
import { keyMode } from "./razorpay";

export interface DriverBookingRow {
  id: string;
  reference: string;
  db_status: string;
  payment_status: PaymentStatus;
  parking: { id: string; title: string; approx_area: string; is_mock: boolean; approx_location: { lat: number; lng: number } | null; cover_photo_path: string | null };
  owner: { id: string; first_name: string; avatar_url: string | null };
  vehicle: { id: string | null; type: string | null; registration_number: string | null; make_model: string | null };
  starts_at: string;
  ends_at: string;
  checked_in_at: string | null;
  checked_out_at: string | null;
  hold_expires_at: string | null;
  parking_fee_paise: number;
  platform_fee_paise: number;
  tax_paise: number;
  total_paise: number;
  refund_paise: number;
  cancellation_policy: string;
  access_method: Booking["access_method"];
  access: { address: string; lat: number; lng: number; instructions: string; entrance_photo_path: string | null } | null;
  extensions: Booking["extensions"];
  reviewed: boolean;
  payment: { provider: string; payment_id: string | null; method: string | null } | null;
  /** Owner's terms version the driver accepted (migration 000013). */
  terms_version?: string | null;
  /** Overstay recorded at check-out (migration 000013). */
  overstay_minutes?: number;
  overstay_paise?: number;
  /** Request-to-book: paid first, then the owner answers (migration 000016). */
  needs_approval?: boolean;
  cancelled_by?: string | null;
  created_at: string;
}

/** Database booking_status → the app's status (contract table). */
export function appStatus(db: string): BookingStatus {
  switch (db) {
    case "checked_in":
    case "extension_requested":
    case "overstayed":
      return "active";
    case "refund_pending":
    case "refunded":
      return "cancelled";
    default:
      return db as BookingStatus;
  }
}

const CANCELLED_BY: Record<string, NonNullable<Booking["cancelled_by"]>> = { driver: "driver", host: "owner", admin: "admin", system: "system" };

const VEHICLE: Record<string, VehicleType> = { two_wheeler: "two_wheeler", hatchback: "hatchback", sedan: "sedan", suv: "suv", muv: "other" };

function photo(supabaseUrl: string, path: string | null, kind: Photo["kind"], alt: string): Photo | null {
  if (!path) return null;
  return { id: path, url: `${supabaseUrl}/storage/v1/object/public/listing-photos/${path.split("/").map(encodeURIComponent).join("/")}`, alt, kind };
}

/** Charges added at check-out; same label as the mock adapter. */
export function overstayCharges(row: Pick<DriverBookingRow, "overstay_minutes" | "overstay_paise">): Booking["additional_charges"] {
  if (!row.overstay_paise) return [];
  return [{ label: `Overstay ${row.overstay_minutes ?? 0} min (after ${RULES.overstayGraceMinutes} min grace)`, paise: row.overstay_paise }];
}

/**
 * How the driver gets in: a 6-digit code for the owner (host_assisted) or a QR
 * code for security (security_assisted), once ACCESS_TOKEN_SECRET is set;
 * otherwise, and for open access, they check themselves in.
 */
export function checkInAccess(row: Pick<DriverBookingRow, "id" | "ends_at" | "access_method">, secret?: string | null) {
  const method: CheckInMethod = row.access_method === "host_assisted" ? "otp" : row.access_method === "security_assisted" ? "qr" : "self";
  if (method === "self" || !secret) return { check_in_method: "self" as const, otp: null, qr_payload: null };
  return { check_in_method: method, otp: checkInOtp(secret, row.id), qr_payload: checkInQr(secret, row.id, row.ends_at) };
}

export function toDriverBooking(
  row: DriverBookingRow,
  opts: { supabaseUrl: string; razorpayKeyId?: string | null; now?: number; accessSecret?: string | null },
): Booking {
  const now = opts.now ?? Date.now();
  const policy = POLICIES[(row.cancellation_policy as CancellationPolicyKey) in POLICIES ? (row.cancellation_policy as CancellationPolicyKey) : "moderate"];
  const [make, ...model] = (row.vehicle.make_model ?? "").split(" ");
  const cover = photo(opts.supabaseUrl, row.parking.cover_photo_path, "space", row.parking.title);
  return {
    id: row.id,
    reference: row.reference,
    status: appStatus(row.db_status),
    payment_status: row.payment_status,
    parking: {
      id: row.parking.id, title: row.parking.title, approx_area: row.parking.approx_area, is_mock: row.parking.is_mock,
      approx_location: row.parking.approx_location ?? { lat: 0, lng: 0 },
      cover_photo: cover as Booking["parking"]["cover_photo"],
    },
    owner: row.owner,
    vehicle: {
      id: row.vehicle.id ?? "", type: VEHICLE[row.vehicle.type ?? ""] ?? "other", registration_number: row.vehicle.registration_number ?? "",
      make: make || null, model: model.join(" ") || null, colour: null,
    } as Booking["vehicle"],
    starts_at: row.starts_at, ends_at: row.ends_at, checked_in_at: row.checked_in_at, checked_out_at: row.checked_out_at,
    hold_expires_at: row.hold_expires_at,
    needs_approval: row.needs_approval ?? false,
    cancelled_by: CANCELLED_BY[row.cancelled_by ?? ""] ?? null,
    parking_fee_paise: row.parking_fee_paise, platform_fee_paise: row.platform_fee_paise, tax_paise: row.tax_paise, total_paise: row.total_paise,
    additional_charges: overstayCharges(row),
    refund_paise: row.refund_paise,
    cancellation_policy: policy,
    access_method: row.access_method,
    access: row.access ? {
      address: row.access.address, location: { lat: row.access.lat, lng: row.access.lng },
      entrance_photo: photo(opts.supabaseUrl, row.access.entrance_photo_path, "entrance", "Entrance"),
      instructions: row.access.instructions,
      ...checkInAccess(row, opts.accessSecret),
    } : null,
    extensions: row.extensions ?? [],
    reviewed: row.reviewed,
    check_in_deadline: new Date(Date.parse(row.starts_at) + RULES.noShowGraceMinutes * 60_000).toISOString(),
    driver_details: null,
    terms_version: row.terms_version ?? null,
    payment: row.payment ? {
      provider: row.payment.provider === "razorpay" ? "razorpay" : "mock", payment_id: row.payment.payment_id, method: row.payment.method,
      test_mode: row.payment.provider !== "razorpay" || keyMode(opts.razorpayKeyId) === "test",
    } : null,
    created_at: row.created_at,
    server_now: new Date(now).toISOString(),
  };
}
