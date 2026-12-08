import { z } from "zod";

export const vehicleClassSchema = z.enum(["two_wheeler", "hatchback", "sedan", "suv", "muv"]);

/** Indian mobile numbers, normalised to +91XXXXXXXXXX. */
export const phoneSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, ""))
  .refine((v) => /^(\+91)?[6-9]\d{9}$/.test(v), "Enter a valid 10-digit Indian mobile number")
  .transform((v) => (v.startsWith("+91") ? v : `+91${v}`));

export const registrationSchema = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase().replace(/\s+/g, ""))
  .refine((v) => /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{1,4}$|^\d{2}BH\d{4}[A-Z]{1,2}$/.test(v), "Use a format like KA05MN1234");

const optionalCm = (min: number, max: number) =>
  z.preprocess((v) => (v === "" || v === null || v === undefined ? null : Number(v)), z.number().int().min(min).max(max).nullable());

export const vehicleSchema = z.object({
  vehicle_class: vehicleClassSchema,
  registration_number: registrationSchema,
  make_model: z.string().trim().min(1, "Enter the make and model").max(80),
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

export const passwordSchema = z
  .string()
  .min(8, "At least 8 characters")
  .max(72)
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), "Use letters and numbers");

export const deleteAccountSchema = z.object({ confirm: z.literal("DELETE") });
