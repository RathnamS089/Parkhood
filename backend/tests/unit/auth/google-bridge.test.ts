/** Turning a checked Firebase identity into a one-time Supabase sign-in (with a fake Supabase admin API). */
import { describe, expect, it, vi } from "vitest";
import { BridgeError, oneTimeSignIn } from "@backend/lib/auth/google-bridge";
import type { FirebaseIdentity } from "@backend/lib/auth/firebase-token";

const who: FirebaseIdentity = { uid: "fb1", email: "priya@example.com", name: "Priya Sharma", picture: null, provider: "google.com" };
const NOW = new Date("2026-12-15T06:00:00Z");

function fakeAdmin(opts: { exists?: boolean; confirmed?: boolean; bannedUntil?: string | null; createFails?: boolean } = {}) {
  const user = () => ({ id: "u1", email: who.email, email_confirmed_at: opts.confirmed === false ? null : "2026-12-01T00:00:00Z", banned_until: opts.bannedUntil ?? null });
  let links = 0;
  const admin = {
    createUser: vi.fn(async () => {
      if (opts.createFails) return { data: { user: null }, error: { code: "unexpected_failure", message: "boom" } };
      if (opts.exists) return { data: { user: null }, error: { code: "email_exists", message: "A user with this email address has already been registered" } };
      return { data: { user: user() }, error: null };
    }),
    generateLink: vi.fn(async () => {
      links += 1;
      return { data: { user: user(), properties: { hashed_token: `hash-${links}`, verification_type: "magiclink" } }, error: null };
    }),
    updateUserById: vi.fn(async () => {
      opts.confirmed = true;
      return { data: { user: user() }, error: null };
    }),
  };
  return admin;
}

describe("oneTimeSignIn", () => {
  it("creates a confirmed account on the first Google sign-in, with name but no roles from the client", async () => {
    const admin = fakeAdmin();
    const r = await oneTimeSignIn(admin as never, who, NOW);
    expect(r).toEqual({ userId: "u1", tokenHash: "hash-1", type: "magiclink", created: true });
    expect(admin.createUser).toHaveBeenCalledWith(expect.objectContaining({
      email: "priya@example.com", email_confirm: true, user_metadata: { full_name: "Priya Sharma", avatar_url: undefined },
    }));
    expect(JSON.stringify(admin.createUser.mock.calls)).not.toMatch(/role/);
  });

  it("signs in to the existing account with the same email", async () => {
    const admin = fakeAdmin({ exists: true });
    const r = await oneTimeSignIn(admin as never, who, NOW);
    expect(r).toMatchObject({ userId: "u1", created: false });
    expect(admin.updateUserById).not.toHaveBeenCalled();
  });

  it("replaces the password of an existing account that never confirmed its email before letting Google in", async () => {
    const admin = fakeAdmin({ exists: true, confirmed: false });
    const r = await oneTimeSignIn(admin as never, who, NOW);
    expect(admin.updateUserById).toHaveBeenCalledWith("u1", expect.objectContaining({ email_confirm: true, password: expect.stringMatching(/.{30,}/) }));
    expect(r.tokenHash).toBe("hash-2"); // a fresh link, made after the change
  });

  it("refuses suspended accounts", async () => {
    await expect(oneTimeSignIn(fakeAdmin({ exists: true, bannedUntil: "2126-01-01T00:00:00Z" }) as never, who, NOW)).rejects.toMatchObject({ status: 403 });
    await expect(oneTimeSignIn(fakeAdmin({ exists: true, bannedUntil: "2026-01-01T00:00:00Z" }) as never, who, NOW)).resolves.toMatchObject({ userId: "u1" });
  });

  it("reports Supabase failures without details", async () => {
    await expect(oneTimeSignIn(fakeAdmin({ createFails: true }) as never, who, NOW)).rejects.toBeInstanceOf(BridgeError);
  });
});
