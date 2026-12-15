"use client";

import type { Auth, AuthProvider } from "firebase/auth";

/**
 * "Continue with Google" through Firebase Authentication, the same Firebase
 * project as the ParkFee driver app. Firebase opens the Google popup and
 * returns a Firebase ID token; the ParkFee backend (POST /api/auth/firebase)
 * checks it and returns a Supabase session for the ParkFee account with the
 * same email. Firebase keeps no session of its own here.
 *
 * The SDK is loaded before the click (preloadGoogle) because browsers block a
 * popup opened after a slow download.
 */

const config = process.env.NEXT_PUBLIC_FIREBASE_API_KEY && process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
  && process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID && process.env.NEXT_PUBLIC_FIREBASE_APP_ID
  ? {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  }
  : null;

export const firebaseConfigured = Boolean(config);

type Mods = { auth: Auth; provider: AuthProvider; signInWithPopup: typeof import("firebase/auth").signInWithPopup; signOut: typeof import("firebase/auth").signOut };
let loading: Promise<Mods> | null = null;
let ready: Mods | null = null;

export function preloadGoogle(): Promise<Mods> {
  if (!config) return Promise.reject(new Error("Google sign-in isn't set up for the owner app."));
  loading ??= (async () => {
    const [{ initializeApp, getApps }, fa] = await Promise.all([import("firebase/app"), import("firebase/auth")]);
    const app = getApps().find(item => item.name === "parkfee-owner") ?? initializeApp(config, "parkfee-owner");
    let auth: Auth;
    try {
      auth = fa.initializeAuth(app, { persistence: fa.inMemoryPersistence, popupRedirectResolver: fa.browserPopupRedirectResolver });
    } catch {
      auth = fa.getAuth(app);
    }
    const provider = new fa.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    ready = { auth, provider, signInWithPopup: fa.signInWithPopup, signOut: fa.signOut };
    return ready;
  })();
  loading.catch(() => { loading = null; });
  return loading;
}

/** The person closed the Google window. */
export class GoogleCancelled extends Error {
  constructor() { super("Google sign-in was cancelled."); }
}

const messages: Record<string, string> = {
  "auth/popup-blocked": "Your browser blocked the Google window. Allow pop-ups for this site and try again.",
  "auth/unauthorized-domain": "Google sign-in isn't allowed on this web address yet. Add it in Firebase → Authentication → Settings → Authorized domains.",
  "auth/operation-not-allowed": "Google sign-in is turned off for this Firebase project. Turn on Google in Firebase → Authentication → Sign-in method.",
  "auth/network-request-failed": "You seem to be offline. Check your connection and try again.",
  "auth/too-many-requests": "Too many attempts. Wait a minute and try again.",
};

/** Opens the Google popup and returns a Firebase ID token. Call it straight from a click. */
export async function googleIdToken(): Promise<string> {
  const mods = ready ?? await preloadGoogle();
  try {
    const result = await mods.signInWithPopup(mods.auth, mods.provider);
    const token = await result.user.getIdToken();
    void mods.signOut(mods.auth).catch(() => {});
    return token;
  } catch (issue) {
    const code = (issue as { code?: string }).code ?? "";
    if (["auth/popup-closed-by-user", "auth/cancelled-popup-request", "auth/user-cancelled"].includes(code)) throw new GoogleCancelled();
    throw new Error(messages[code] ?? "Google sign-in didn't work. Try again.");
  }
}
