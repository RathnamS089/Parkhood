import { z } from "zod";

/**
 * Public env (safe for the browser). Every integration is optional so the app
 * can boot in development; features whose credentials are missing show a
 * clear "not configured" state instead of pretending to work.
 */
const publicSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20).optional(),
  NEXT_PUBLIC_SITE_URL: z.url().default("http://localhost:3000"),
  NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: z.string().optional(),
  NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID: z.string().optional(),
  NEXT_PUBLIC_PHONE_AUTH_ENABLED: z.enum(["true", "false"]).default("false"),
  NEXT_PUBLIC_GOOGLE_AUTH_ENABLED: z.enum(["true", "false"]).default("false"),
  NEXT_PUBLIC_SUPPORT_EMAIL: z.email().optional(),
  // Firebase web app config (Firebase console → Project settings → Your apps → Web app).
  // Public by design: Firebase's apiKey only names the project, it grants nothing.
  NEXT_PUBLIC_FIREBASE_API_KEY: z.string().optional(),
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: z.string().optional(),
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: z.string().optional(),
  NEXT_PUBLIC_FIREBASE_APP_ID: z.string().optional(),
});

export const publicEnv = publicSchema.parse({
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL || undefined,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || undefined,
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL || undefined,
  NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || undefined,
  NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID: process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID || undefined,
  NEXT_PUBLIC_PHONE_AUTH_ENABLED: process.env.NEXT_PUBLIC_PHONE_AUTH_ENABLED || undefined,
  NEXT_PUBLIC_GOOGLE_AUTH_ENABLED: process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED || undefined,
  NEXT_PUBLIC_SUPPORT_EMAIL: process.env.NEXT_PUBLIC_SUPPORT_EMAIL || undefined,
  // Written out one by one: Next.js only inlines NEXT_PUBLIC_* values it can see by name.
  NEXT_PUBLIC_FIREBASE_API_KEY: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || undefined,
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || undefined,
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || undefined,
  NEXT_PUBLIC_FIREBASE_APP_ID: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || undefined,
});

export const supabaseConfigured = Boolean(
  publicEnv.NEXT_PUBLIC_SUPABASE_URL && publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);

/**
 * Google sign-in through Firebase Authentication: set when the four Firebase
 * web values are present. Firebase only proves who the person is; the account,
 * session, roles and RLS stay in Supabase (see docs/authentication.md).
 */
export const firebaseConfig = publicEnv.NEXT_PUBLIC_FIREBASE_API_KEY && publicEnv.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN && publicEnv.NEXT_PUBLIC_FIREBASE_PROJECT_ID && publicEnv.NEXT_PUBLIC_FIREBASE_APP_ID
  ? {
      apiKey: publicEnv.NEXT_PUBLIC_FIREBASE_API_KEY,
      authDomain: publicEnv.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
      projectId: publicEnv.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
      appId: publicEnv.NEXT_PUBLIC_FIREBASE_APP_ID,
    }
  : null;

export const features = {
  /** Google sign-in is set up: through Firebase when it's configured, else (shared mode only) Supabase's own Google provider. */
  googleAuth: Boolean(firebaseConfig) || publicEnv.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED === "true",
  firebaseGoogle: Boolean(firebaseConfig),
  phoneAuth: publicEnv.NEXT_PUBLIC_PHONE_AUTH_ENABLED === "true",
  maps: Boolean(publicEnv.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY),
};
