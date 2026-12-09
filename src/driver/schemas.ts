/** Zod schemas for driver forms (React Hook Form) and their unit tests. */
import { z } from "zod";
import { checkPassword } from "@/lib/password";
import { parsePlate } from "@/lib/plates";
import { ID_TYPES, VEHICLE_TYPES } from "./types";
import { parseIdNumber, parseLicence } from "./lib/identity";

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address."));

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password."),
});

export const registerSchema = z.object({
  full_name: z.string().trim().min(2, "Enter your name.").max(80),
  email: emailSchema,
  password: z.string(),
  accept: z.literal(true, { error: "Please accept the terms to continue." }),
}).superRefine((v, ctx) => {
  const c = checkPassword(v.password, { email: v.email, name: v.full_name });
  if (!c.ok) ctx.addIssue({ code: "custom", path: ["password"], message: c.message ?? "Choose a stronger password." });
});

export const forgotSchema = z.object({ email: emailSchema });

export const resetSchema = z.object({ password: z.string(), confirm: z.string() }).superRefine((v, ctx) => {
  const c = checkPassword(v.password);
  if (!c.ok) ctx.addIssue({ code: "custom", path: ["password"], message: c.message ?? "Choose a stronger password." });
  if (v.password !== v.confirm) ctx.addIssue({ code: "custom", path: ["confirm"], message: "Passwords don't match." });
});

export const indianPhone = z.string().trim().transform((v) => v.replace(/[\s-]/g, "")).refine((v) => /^(\+91)?[6-9]\d{9}$/.test(v), "Enter a 10-digit Indian mobile number.")
  .transform((v) => (v.startsWith("+91") ? v : `+91${v}`));

export const onboardingSchema = z.object({
  full_name: z.string().trim().min(2, "Enter your name.").max(80),
  phone: indianPhone,
  accepted_terms: z.literal(true, { error: "Please accept the terms to continue." }),
});

export const vehicleFormSchema = z.object({
  type: z.enum(VEHICLE_TYPES, { error: "Choose a vehicle type." }),
  registration_number: z.string().trim().min(1, "Enter the number plate.").superRefine((v, ctx) => {
    const p = parsePlate(v);
    if (!p.ok) ctx.addIssue({ code: "custom", message: p.error });
  }),
  make: z.string().trim().max(40).optional().transform((v) => v || null),
  model: z.string().trim().max(40).optional().transform((v) => v || null),
  colour: z.string().trim().max(24).optional().transform((v) => v || null),
  fuel: z.enum(["petrol", "diesel", "cng", "electric", "hybrid", ""]).optional().transform((v) => (v ? v : null)),
  is_default: z.boolean(),
});
export type VehicleFormInput = z.input<typeof vehicleFormSchema>;
export type VehicleFormValues = z.output<typeof vehicleFormSchema>;

/* Booking details: licence + ID. Only the ID's last 4 are kept (lib/identity.ts). */
export const driverDetailsSchema = z.object({
  licence_number: z.string().trim().superRefine((v, ctx) => {
    const r = parseLicence(v);
    if (!r.ok) ctx.addIssue({ code: "custom", message: r.error });
  }),
  id_type: z.enum(ID_TYPES, { error: "Choose an ID type." }),
  id_number: z.string().trim(),
}).superRefine((v, ctx) => {
  const r = parseIdNumber(v.id_type, v.id_number);
  if (!r.ok) ctx.addIssue({ code: "custom", path: ["id_number"], message: r.error });
});
export type DriverDetailsForm = z.infer<typeof driverDetailsSchema>;
