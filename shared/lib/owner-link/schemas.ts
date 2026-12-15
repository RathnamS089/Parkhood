import { z } from "zod";
import { BOOKING_STATUSES, CASH_STATUSES, VEHICLE_TYPES } from "@shared/driver/types";

/** Request bodies of the /api/owner-link routes (types in ./types.ts). Bounded, since anything on localhost can call them. */
const id = z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/, "Invalid id");
const iso = z.string().max(40).refine((s) => !Number.isNaN(Date.parse(s)), "Invalid time");
const text = (max: number) => z.string().max(max);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const paise = z.number().int().min(0).max(100_000_000);
// Owner photos arrive inlined (data:image/...) or as absolute http(s) URLs.
const photoUrl = z.string().max(4_000_000).refine((u) => /^data:image\/(webp|png|jpeg);base64,/.test(u) || /^https?:\/\//.test(u), "Photos must be data: or http(s) URLs");

export const ownerListingSchema = z.object({
  id, ownerId: id,
  status: z.enum(["draft", "pending", "live", "paused", "archived"]),
  verification: z.enum(["unsubmitted", "pending", "approved", "rejected"]),
  updatedAt: iso,
  title: text(120), description: text(2000), address: text(300), area: text(160), entranceLocation: text(300),
  latitude: z.number().min(-90).max(90).nullable(), longitude: z.number().min(-180).max(180).nullable(),
  propertyType: text(80), capacity: z.number().int().min(0).max(50),
  length: z.number().min(0).max(100), width: z.number().min(0).max(100), clearance: z.number().min(0).max(100), entranceWidth: z.number().min(0).max(100),
  vehicles: z.array(text(40)).max(10), facilities: z.array(text(60)).max(20),
  photos: z.array(z.object({ id: text(80), url: photoUrl, category: z.enum(["Parking space", "Entrance", "Access route", "Additional"]) })).max(12),
  hourlyPaise: paise, dailyPaise: paise.nullable(), monthlyPaise: paise.nullable(),
  minMinutes: z.number().int().min(0).max(100_000), maxMinutes: z.number().int().min(0).max(100_000),
  availability: z.object({
    week: z.array(z.object({ day: z.enum(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]), enabled: z.boolean(), opens: hhmm, closes: hhmm, overnight: z.boolean() })).max(7),
    blocks: z.array(z.object({ id: text(80), startsAt: iso, endsAt: iso })).max(200),
    vacation: z.boolean(),
    bufferMinutes: z.number().int().min(0).max(10_080),
    noticeMinutes: z.number().int().min(0).max(10_080),
  }),
  access: z.enum(["self_service", "owner_assisted"]),
  entryInstructions: text(1000), gateInstructions: text(1000), restrictions: text(1000),
  autoApprove: z.boolean(),
});

export const ownerPublishSchema = z.object({
  owner: z.object({ id, name: text(120), bio: text(1000), verification: z.enum(["unsubmitted", "pending", "approved", "rejected"]) }),
  listings: z.array(ownerListingSchema).max(25),
  reserved: z.array(z.object({ bookingId: text(80), listingId: id, bay: z.number().int().min(1).max(50), startsAt: iso, endsAt: iso })).max(500),
});

export const ownerActionSchema = z.object({
  owner_id: id,
  action: z.enum(["approve", "reject", "check_in", "depart", "cancel", "cash_received", "cash_not_received"]),
  credential: z.union([
    z.object({ method: z.literal("otp"), otp: text(12) }),
    z.object({ method: z.literal("qr"), qr_payload: text(300) }),
  ]).optional(),
  reason: text(120).optional(),
  details: text(500).optional(),
});

export const ownerViewSchema = z.object({ owner_id: id });

const driver = z.object({ id, name: text(120) });

export const driverPushSchema = z.object({
  driver,
  bookings: z.array(z.object({
    id, reference: text(24), listing_id: id, driver_name: text(120),
    vehicle: z.object({ type: z.enum(VEHICLE_TYPES), make: text(60).nullable(), model: text(60).nullable(), plate_masked: text(24).nullable() }),
    starts_at: iso, ends_at: iso,
    status: z.enum(BOOKING_STATUSES),
    hold_expires_at: iso.nullable().optional(),
    parking_fee_paise: paise, total_paise: paise,
    cash_paise: paise, cash_status: z.enum(CASH_STATUSES), cash_received_at: iso.nullable(), cash_reported_at: iso.nullable(),
    checked_in_at: iso.nullable(), checked_out_at: iso.nullable(),
    otp: text(12), qr_payload: text(300), created_at: iso,
    review: z.object({ parking_rating: z.number().int().min(1).max(5), owner_rating: z.number().int().min(1).max(5).nullable(), comment: text(1000).nullable(), created_at: iso }).nullable(),
    link_epoch: text(40).nullable(), link_seq: z.number().int().min(0),
  })).max(200),
});

export const driverNoteSchema = z.object({
  driver, booking_id: id, kind: z.enum(["message", "issue"]), text: text(1000), category: text(40).nullable().optional(),
});
