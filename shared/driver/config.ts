/**
 * Driver app runtime configuration, from public env vars only.
 * NEXT_PUBLIC_APP_MODE:
 *   - "mock"   (default) every service uses the labelled in-browser mock adapter
 *   - "shared" services call the shared backend (NEXT_PUBLIC_API_BASE_URL) and Supabase Auth
 * Secret keys never belong here: anything NEXT_PUBLIC_* ships to the browser.
 */
export type AppMode = "mock" | "shared";

const rawMode = process.env.NEXT_PUBLIC_APP_MODE;
export const APP_MODE: AppMode = rawMode === "shared" ? "shared" : "mock";
export const isMockMode = APP_MODE === "mock";

/** Base URL of the shared backend REST API. Defaults to this app's own /api. */
export const API_BASE_URL = (process.env.NEXT_PUBLIC_API_BASE_URL || "/api").replace(/\/$/, "");

export const GOOGLE_MAPS_API_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "";
export const hasGoogleMaps = GOOGLE_MAPS_API_KEY.length > 0;

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
export const hasSupabase = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

/** Cookie the mock auth adapter sets so the route proxy can gate pages in mock mode. */
export const MOCK_SESSION_COOKIE = "pf_mock_session";

/** Default map centre: JP Nagar, Bengaluru (pilot area). */
export const DEFAULT_CENTER = { lat: 12.9063, lng: 77.5857, name: "JP Nagar, Bengaluru" };

/** Rules shared with the backend; the backend re-checks every one of them. */
export const RULES = {
  slotMinutes: 30,
  checkInOpensMinutesBefore: 30,
  overstayGraceMinutes: 10,
  holdMinutes: 10,
  /**
   * Request-to-book: after the driver pays, the owner has this long to accept
   * or decline (never past the start); no answer means a full refund. Same
   * default as platform_config.owner_answer_minutes.
   */
  ownerAnswerMinutes: 15,
  platformFeeBps: 1000, // 10 % of the parking fee
  platformFeeMinPaise: 500, // ₹5
  gstBps: 1800, // GST 18 % on the platform fee only
  maxAdvanceDays: 14,
  /** A booking not checked in this long after its start becomes no_show and the slot goes to the waiting queue. */
  noShowGraceMinutes: 10,
  /** How long the next driver in the queue has to accept a released slot. */
  waitlistOfferMinutes: 5,
  /** Share of the parking fee refunded on a no-show (fees are never refunded). */
  noShowRefundPercent: 0,
} as const;
