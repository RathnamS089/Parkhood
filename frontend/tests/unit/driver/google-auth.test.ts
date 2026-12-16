/**
 * Mock mode's "Continue with Google": the real Google popup (Firebase, mocked
 * here), then the browser account for that Google email. Never a fake sign-in.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const firebase = vi.hoisted(() => ({ enabled: true, signIn: vi.fn() }));

vi.mock("@/lib/firebase-google", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/firebase-google")>();
  return {
    ...real,
    get firebaseGoogleEnabled() {
      return firebase.enabled;
    },
    googleSignIn: firebase.signIn,
  };
});

import { authService, notificationService, resetMockStore } from "@/driver/services";
import { GoogleCancelled, GOOGLE_NOT_SET_UP } from "@/lib/firebase-google";

const asha = { idToken: "token", email: "Asha.K@gmail.com", name: "Asha K", photoUrl: "https://lh3.googleusercontent.com/a/asha" };

beforeEach(async () => {
  resetMockStore();
  await authService.signOut();
  firebase.enabled = true;
  firebase.signIn.mockReset();
});

describe("Google sign-in (mock mode)", () => {
  it("says Google isn't set up, without signing anyone in, when the Firebase keys are missing", async () => {
    firebase.enabled = false;
    await expect(authService.signInWithGoogle("/")).rejects.toMatchObject({ code: "unavailable", message: GOOGLE_NOT_SET_UP });
    expect(firebase.signIn).not.toHaveBeenCalled();
    expect(await authService.getSession()).toBeNull();
  });

  it("creates a browser account for a new Google email, not yet onboarded", async () => {
    firebase.signIn.mockResolvedValue(asha);
    const s = await authService.signInWithGoogle("/");
    expect(s?.user).toMatchObject({ email: "asha.k@gmail.com", full_name: "Asha K", avatar_url: asha.photoUrl, onboarded_at: null });
    expect(s?.user.email).not.toBe("driver@parkfee.dev");
    expect((await authService.getSession())?.user.id).toBe(s?.user.id);
    expect((await notificationService.list()).some((n) => n.title === "Welcome to ParkFee")).toBe(true);
    // Google is the way in: there's no password anyone could guess.
    await expect(authService.signIn("asha.k@gmail.com", "")).rejects.toMatchObject({ code: "unauthenticated" });

    // Signing in with Google again lands in the same account.
    await authService.signOut();
    const again = await authService.signInWithGoogle("/");
    expect(again?.user.id).toBe(s?.user.id);
  });

  it("signs in to the existing account with that email", async () => {
    firebase.signIn.mockResolvedValue({ ...asha, email: "Driver@ParkFee.dev", name: "Someone Else" });
    const s = await authService.signInWithGoogle("/");
    expect(s?.user.email).toBe("driver@parkfee.dev");
    expect(s?.user.onboarded_at).not.toBeNull();
    expect(s?.user.full_name).not.toBe("Someone Else");
  });

  it("stays signed out when the Google window is closed", async () => {
    firebase.signIn.mockRejectedValue(new GoogleCancelled());
    await expect(authService.signInWithGoogle("/")).rejects.toBeInstanceOf(GoogleCancelled);
    expect(await authService.getSession()).toBeNull();
  });
});
