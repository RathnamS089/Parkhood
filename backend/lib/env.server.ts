import "server-only";
import { z } from "zod";

const serverSchema = z.object({
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20).optional(),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  // Tests only: point the Razorpay client at a local fake API. Ignored for live keys.
  RAZORPAY_API_BASE_URL: z.url().optional(),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default("gemini-3.8-flash"),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  CRON_SECRET: z.string().optional(),
  ACCESS_TOKEN_SECRET: z.string().optional(),
  // Firebase project id for checking Firebase ID tokens (Google sign-in). Defaults to
  // NEXT_PUBLIC_FIREBASE_PROJECT_ID; no service account is needed to verify tokens.
  FIREBASE_PROJECT_ID: z.string().optional(),
  // Mapillary client token (free, mapillary.com/dashboard/developers): street photos of public lots.
  MAPILLARY_ACCESS_TOKEN: z.string().optional(),
});

export const serverEnv = serverSchema.parse(
  Object.fromEntries(Object.keys(serverSchema.shape).map((k) => [k, process.env[k] || undefined])),
);
