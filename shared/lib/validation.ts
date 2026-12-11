import { z } from "zod";
import { checkPassword, MAX_LENGTH } from "@shared/lib/password";
import { parsePlate } from "@shared/lib/plates";

export const vehicleClassSchema = z.enum(["two_wheeler", "hatchback", "sedan", "suv", "muv"]);

/** Indian mobile numbers, normalised to +91XXXXXXXXXX. */
export const phoneSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, ""))
  .refine((v) => /^(\+91)?[6-9]\d{9}$/.test(v), "Enter a valid 10-digit Indian mobile number")
  .transform((v) => (v.startsWith("+91") ? v : `+91${v}`));

/** Indian registration number (standard or BH series), stored without spaces. */
export const registrationSchema = z.string().transform((v, ctx) => {
  const r = parsePlate(v);
  if (!r.ok) {
    ctx.addIssue({ code: "custom", message: r.error });
    return z.NEVER;
  }
  return r.plate.canonical;
});

export const FUEL_TYPES = ["petrol", "diesel", "cng", "electric", "hybrid"] as const;

const optionalCm = (min: number, max: number) =>
  z.preprocess((v) => (v === "" || v === null || v === undefined ? null : Number(v)), z.number().int().min(min).max(max).nullable());

export const vehicleSchema = z.object({
  vehicle_class: vehicleClassSchema,
  registration_number: registrationSchema,
  make_model: z.string().trim().min(1, "Enter the make and model").max(80),
  make: z.string().trim().max(40).nullable().optional(),
  model: z.string().trim().max(60).nullable().optional(),
  fuel_type: z.enum(FUEL_TYPES).nullable().optional(),
  colour: z.string().trim().max(30).nullable().optional(),
  length_cm: optionalCm(100, 700).optional(),
  width_cm: optionalCm(50, 300).optional(),
  height_cm: optionalCm(80, 400).optional(),
  is_ev: z.boolean().default(false),
  is_default: z.boolean().default(false),
});
export type VehicleInput = z.input<typeof vehicleSchema>;

export const profileUpdateSchema = z.object({
  full_name: z.string().trim().min(2, "Enter your full name").max(120).optional(),
  phone: phoneSchema.nullable().optional(),
  theme: z.enum(["light", "dark", "system"]).optional(),
  profile_visibility: z.enum(["public", "bookings_only"]).optional(),
});

export const onboardingSchema = z.object({
  full_name: z.string().trim().min(2, "Enter your full name").max(120),
  phone: phoneSchema,
  accept_terms: z.literal(true, { error: "You must accept the Terms and Privacy Policy" }),
  vehicle: vehicleSchema.optional(),
});

export const modeSchema = z.object({ mode: z.enum(["driver", "host"]) });

export const notificationPrefsSchema = z.object({
  push_enabled: z.boolean(),
  email_enabled: z.boolean(),
  sms_enabled: z.boolean(),
  booking_alerts: z.boolean(),
  payment_alerts: z.boolean(),
  marketing: z.boolean(),
  reminder_minutes: z.array(z.number().int().min(5).max(10080)).max(5),
});

/** Strong password (see lib/password.ts). Forms also pass name/email for a stricter check. */
export const passwordSchema = z
  .string()
  .max(MAX_LENGTH, `Use at most ${MAX_LENGTH} characters`)
  .superRefine((v, ctx) => {
    const r = checkPassword(v);
    if (!r.ok) ctx.addIssue({ code: "custom", message: r.message ?? "Choose a stronger password" });
  });

export const deleteAccountSchema = z.object({ confirm: z.literal("DELETE") });

/** Keep is_ev consistent with fuel_type when the client sends a fuel type. */
export function withEv<T extends { fuel_type?: string | null; is_ev?: boolean }>(v: T): T {
  return v.fuel_type ? { ...v, is_ev: v.fuel_type === "electric" } : v;
}
