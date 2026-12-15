import type { FirebaseApp } from "firebase/app";
import type { Auth, AuthProvider } from "firebase/auth";
import { firebaseConfig } from "@shared/lib/env";

/**
 * "Continue with Google" through Firebase Authentication. Firebase runs the
 * Google popup and hands back a Firebase ID token; the server
 * (POST /api/auth/firebase) checks it and signs the person in to their
 * ParkFee account. Firebase keeps no session of its own here (in-memory
 * persistence, signed out right after), so there is one session: Supabase's.
 *
 * The SDK is loaded ahead of the click (preloadFirebaseGoogle) because a
 * popup opened after an await is blocked by browsers.
 */

type Mods = { auth: Auth; provider: AuthProvider; signInWithPopup: typeof import("firebase/auth").signInWithPopup; signOut: typeof import("firebase/auth").signOut };

let loading: Promise<Mods> | null = null;
let ready: Mods | null = null;

export const firebaseGoogleEnabled = Boolean(firebaseConfig);

export function preloadFirebaseGoogle(): Promise<Mods> {
  if (!firebaseConfig) return Promise.reject(new Error("Google sign-in isn't set up."));
  loading ??= (async () => {
    const [{ initializeApp, getApps }, fa] = await Promise.all([import("firebase/app"), import("firebase/auth")]);
    const app: FirebaseApp = getApps().find((a) => a.name === "parkfee") ?? initializeApp(firebaseConfig!, "parkfee");
    let auth: Auth;
    try {
      auth = fa.initializeAuth(app, { persistence: fa.inMemoryPersistence, popupRedirectResolver: fa.browserPopupRedirectResolver });
    } catch {
      auth = fa.getAuth(app); // already initialised (hot reload)
    }
    const provider = new fa.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    ready = { auth, provider, signInWithPopup: fa.signInWithPopup, signOut: fa.signOut };
    return ready;
  })();
  loading.catch(() => (loading = null));
  return loading;
}

/** Thrown when the person closed the Google window: not an error worth showing. */
export class GoogleCancelled extends Error {
  constructor() {
    super("Google sign-in was cancelled.");
  }
}

const MESSAGES: Record<string, string> = {
  "auth/popup-blocked": "Your browser blocked the Google window. Allow pop-ups for this site and try again.",
  "auth/unauthorized-domain": "Google sign-in isn't allowed on this web address yet. Add it in Firebase → Authentication → Settings → Authorized domains.",
  "auth/operation-not-allowed": "Google sign-in is turned off for this Firebase project. Turn on Google in Firebase → Authentication → Sign-in method.",
  "auth/network-request-failed": "You seem to be offline. Check your connection and try again.",
  "auth/too-many-requests": "Too many attempts. Wait a minute and try again.",
  "auth/user-disabled": "This Google sign-in has been turned off. Contact ParkFee support.",
  "auth/invalid-api-key": "The Firebase settings for this site are wrong (API key). Check NEXT_PUBLIC_FIREBASE_API_KEY.",
};

export function firebaseErrorMessage(code: string | undefined) {
  return (code && MESSAGES[code]) || "Google sign-in didn't work. Try again.";
}

/** Opens the Google popup and returns a fresh Firebase ID token. Call it straight from a click handler. */
export async function googleIdToken(): Promise<string> {
  const mods = ready ?? (await preloadFirebaseGoogle());
  try {
    const result = await mods.signInWithPopup(mods.auth, mods.provider);
    const token = await result.user.getIdToken();
    void mods.signOut(mods.auth).catch(() => {});
    return token;
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request" || code === "auth/user-cancelled") throw new GoogleCancelled();
    throw new Error(firebaseErrorMessage(code));
  }
}
