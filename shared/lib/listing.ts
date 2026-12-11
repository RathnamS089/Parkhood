import { z } from "zod";
import { phoneSchema, vehicleClassSchema } from "@shared/lib/validation";

/** Wizard steps, in order. `key` is also the PATCH `step` name where one exists. */
export const WIZARD_STEPS = [
  { n: 1, key: "location", title: "Location", blurb: "Where the space is, and where drivers enter." },
  { n: 2, key: "spaces", title: "Spaces", blurb: "Size of each space and which vehicles fit." },
  { n: 3, key: "photos", title: "Photos", blurb: "The space, the entrance and the way in." },
  { n: 4, key: "facilities", title: "Facilities", blurb: "What drivers get." },
  { n: 5, key: "availability", title: "Availability", blurb: "When the space is free each week." },
  { n: 6, key: "pricing", title: "Pricing", blurb: "What drivers pay and what you earn." },
  { n: 7, key: "access", title: "Access", blurb: "How drivers get in, and your rules." },
  { n: 8, key: "declarations", title: "Declarations", blurb: "Confirm you can rent this space." },
  { n: 9, key: "preview", title: "Preview", blurb: "Title, description and a final check." },
] as const;
export type WizardStepKey = (typeof WIZARD_STEPS)[number]["key"];

/** Readiness codes from public.listing_missing_items(), mapped to a label and the step that fixes them. */
export const MISSING_LABELS: Record<string, { label: string; step: number }> = {
  title: { label: "A title of at least 8 characters", step: 9 },
  description: { label: "A description of at least 40 characters", step: 9 },
  location: { label: "Address, locality and map pin", step: 1 },
  spaces: { label: "At least one active space", step: 2 },
  photo_space: { label: "A photo of the space", step: 3 },
  photo_entrance: { label: "A photo of the entrance", step: 3 },
  availability: { label: "Weekly availability", step: 5 },
  pricing: { label: "An hourly price", step: 6 },
  access: { label: "Entry instructions for drivers", step: 7 },
  declarations: { label: "All three declarations", step: 8 },
};

export const STATUS_LABEL: Record<string, { label: string; tone: "neutral" | "success" | "warning" | "danger" }> = {
  draft: { label: "Draft", tone: "neutral" },
  pending_verification: { label: "Awaiting verification", tone: "warning" },
  published: { label: "Live", tone: "success" },
  paused: { label: "Paused", tone: "neutral" },
  rejected: { label: "Needs changes", tone: "danger" },
  archived: { label: "Archived", tone: "neutral" },
};

export const PROPERTY_TYPES = {
  independent_house: "Independent house",
  apartment: "Apartment",
  villa: "Villa / gated community",
  commercial: "Commercial building",
  other: "Other",
} as const;

export const ACCESS_METHODS = {
  open_access: "Open access: drivers park without meeting anyone",
  host_assisted: "Host assisted: you or family open the gate",
  security_assisted: "Security assisted: building security lets drivers in",
} as const;

export const FACILITIES = {
  cctv: "CCTV",
  security_guard: "Security guard",
  lighting: "Lit at night",
  ev_charging: "EV charging",
  weather_protection: "Covered from rain",
  independent_access: "Independent access",
  gated: "Gated",
} as const;

export const PHOTO_KINDS = {
  space: "The space",
  entrance: "Entrance / gate",
  access_route: "Way in",
  other: "Other",
} as const;

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

// Bengaluru urban district, generously bounded.
const lat = z.number().min(12.6).max(13.4);
const lng = z.number().min(77.2).max(78.0);
const optText = (max: number) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), z.string().trim().max(max).nullable().optional());
const optInt = (min: number, max: number) =>
  z.preprocess((v) => (v === "" || v === undefined ? null : v === null ? null : Number(v)), z.number().int().min(min).max(max).nullable().optional());
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");

export const locationSchema = z.object({
  property_type: z.enum(Object.keys(PROPERTY_TYPES) as [keyof typeof PROPERTY_TYPES]),
  locality: z.string().trim().min(3, "Enter the locality, e.g. JP Nagar 6th Phase").max(80),
  address_line: z.string().trim().min(5, "Enter the full address").max(300),
  landmark: optText(120),
  pincode: z.string().trim().regex(/^56\d{4}$/, "Enter a Bengaluru pincode (56xxxx)"),
  lat,
  lng,
  entrance_lat: lat.nullable().optional(),
  entrance_lng: lng.nullable().optional(),
});

export const spaceSchema = z.object({
  id: z.uuid().optional(),
  label: z.string().trim().min(1).max(40),
  length_cm: z.coerce.number().int().min(150, "At least 150 cm").max(1500),
  width_cm: z.coerce.number().int().min(80, "At least 80 cm").max(600),
  max_height_cm: optInt(100, 600),
  entrance_width_cm: optInt(80, 1000),
  turning_clearance_cm: optInt(0, 2000),
  supported_classes: z.array(vehicleClassSchema).min(1, "Pick at least one vehicle type"),
  covered: z.boolean(),
  is_active: z.boolean().default(true),
});
export const spacesSchema = z.object({
  spaces: z.array(spaceSchema).min(1, "Add at least one space").max(20)
    .refine((s) => new Set(s.map((x) => x.label.toLowerCase())).size === s.length, "Each space needs a different name"),
});

export const facilitiesSchema = z.object(
  Object.fromEntries(Object.keys(FACILITIES).map((k) => [k, z.boolean()])) as Record<keyof typeof FACILITIES, z.ZodBoolean>,
);

export const windowSchema = z.object({
  weekday: z.number().int().min(0).max(6),
  start_time: hhmm,
  end_time: z.union([hhmm, z.literal("24:00")]),
}).refine((w) => w.start_time !== w.end_time, "Start and end cannot be the same");
export const availabilitySchema = z.object({
  windows: z.array(windowSchema).max(42),
  buffer_minutes: z.coerce.number().int().min(0).max(240),
  min_notice_minutes: z.coerce.number().int().min(0).max(10080),
  advance_booking_days: z.coerce.number().int().min(1).max(365),
});

const paise = (min: number, max: number) => z.coerce.number().int().min(min).max(max);
export const pricingSchema = z.object({
  hourly_paise: paise(500, 100000),
  daily_paise: paise(1000, 500000).nullable().optional(),
  weekly_paise: paise(5000, 2000000).nullable().optional(),
  monthly_paise: paise(10000, 5000000).nullable().optional(),
  weekend_hourly_paise: paise(500, 100000).nullable().optional(),
  min_duration_minutes: z.coerce.number().int().min(30).max(43200),
  max_duration_minutes: z.coerce.number().int().min(60).max(132480),
  long_stay_discount_bps: z.coerce.number().int().min(0).max(5000),
}).refine((p) => p.max_duration_minutes >= p.min_duration_minutes, { message: "Maximum must be at least the minimum", path: ["max_duration_minutes"] });

export const accessSchema = z.object({
  access_method: z.enum(Object.keys(ACCESS_METHODS) as [keyof typeof ACCESS_METHODS]),
  instant_book: z.boolean(),
  cancellation_policy: z.enum(["flexible", "moderate", "strict"]),
  entry_instructions: z.string().trim().min(10, "Tell drivers how to get in (at least 10 characters)").max(2000),
  gate_code_hint: optText(200),
  emergency_contact_phone: z.preprocess((v) => (v === "" ? null : v), phoneSchema.nullable().optional()),
  emergency_procedure: optText(1000),
  house_rules: optText(2000),
  restrictions: optText(1000),
});

export const declarationsSchema = z.object({
  declared_owner_or_permitted: z.boolean(),
  declared_accurate: z.boolean(),
  declared_not_public_land: z.boolean(),
});

export const detailsSchema = z.object({
  title: z.string().trim().min(8, "At least 8 characters").max(100),
  description: z.string().trim().min(40, "At least 40 characters").max(2000),
});

export const listingPatchSchema = z.discriminatedUnion("step", [
  z.object({ step: z.literal("location"), data: locationSchema }),
  z.object({ step: z.literal("spaces"), data: spacesSchema }),
  z.object({ step: z.literal("facilities"), data: facilitiesSchema }),
  z.object({ step: z.literal("availability"), data: availabilitySchema }),
  z.object({ step: z.literal("pricing"), data: pricingSchema }),
  z.object({ step: z.literal("access"), data: accessSchema }),
  z.object({ step: z.literal("declarations"), data: declarationsSchema }),
  z.object({ step: z.literal("details"), data: detailsSchema }),
]);
export type ListingPatch = z.infer<typeof listingPatchSchema>;

export const photoCreateSchema = z.object({
  storage_path: z.string().min(10).max(300),
  kind: z.enum(Object.keys(PHOTO_KINDS) as [keyof typeof PHOTO_KINDS]),
  caption: optText(120),
});

export const submitSchema = z.object({
  document_paths: z.array(z.string().min(10).max(300)).max(5).default([]),
  notes: optText(1000),
});

export const statusChangeSchema = z.object({ status: z.enum(["paused", "published", "archived", "draft"]) });

export const exceptionSchema = z.object({
  kind: z.enum(["blocked", "open"]),
  starts_at: z.iso.datetime({ offset: true }),
  ends_at: z.iso.datetime({ offset: true }),
  reason: optText(200),
}).refine((e) => new Date(e.ends_at) > new Date(e.starts_at), { message: "End must be after start", path: ["ends_at"] });

export const reviewSchema = z.object({
  approve: z.boolean(),
  notes: optText(1000),
}).refine((r) => r.approve || (r.notes ?? "").length >= 5, { message: "Give the host a reason", path: ["notes"] });

/** Host take-home for a parking fee, given commission in basis points. */
export function hostTakeHome(feePaise: number, commissionBps: number) {
  const commission = Math.round((feePaise * commissionBps) / 10000);
  return { commission, payout: feePaise - commission };
}

/** Public URL for an image in the public listing-photos bucket. */
export function listingPhotoUrl(supabaseUrl: string | undefined, path: string) {
  if (!supabaseUrl) return "";
  return `${supabaseUrl}/storage/v1/object/public/listing-photos/${path.split("/").map(encodeURIComponent).join("/")}`;
}

/** "08:00:00" -> "08:00" */
export const hm = (t: string) => t.slice(0, 5);
