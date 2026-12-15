import { randomBytes } from "node:crypto";
import type { EmailOtpType, SupabaseClient, User } from "@supabase/supabase-js";
import type { FirebaseIdentity } from "./firebase-token";

/**
 * Firebase proves who someone is (their Google account); Supabase stays the
 * one account system: profiles, roles (user_roles), RLS, sessions and admin
 * suspensions all keep working unchanged. This turns a checked Firebase
 * identity into a one-time Supabase sign-in for the ParkFee account with the
 * same verified email, creating it on first sign-in.
 *
 * Accounts are matched by email, as Supabase does itself when it links a
 * Google identity to an account with the same verified email. One guard on
 * top: if the matching account never confirmed its email, whoever created it
 * may not own that inbox, so its password is replaced with a random one before
 * the Google owner gets in (they can set a new one with "Forgot password").
 */

type AdminAuth = SupabaseClient["auth"]["admin"];

export interface OneTimeSignIn {
  userId: string;
  tokenHash: string;
  type: EmailOtpType;
  created: boolean;
}

export class BridgeError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

const SUSPENDED = "This account is suspended. Contact ParkFee support to appeal.";

/** A long random password nobody knows: an unconfirmed account's old password stops working. */
export function unguessablePassword() {
  return `${randomBytes(24).toString("base64url")}Aa1`;
}

async function magicLink(admin: AdminAuth, email: string) {
  const { data, error } = await admin.generateLink({ type: "magiclink", email });
  if (error || !data?.properties?.hashed_token || !data.user) {
    console.error("[auth] generateLink", error);
    throw new BridgeError("ParkFee couldn't open your account. Try again in a minute.", 502);
  }
  return { user: data.user, tokenHash: data.properties.hashed_token, type: (data.properties.verification_type || "magiclink") as EmailOtpType };
}

const banned = (user: User, now: Date) => Boolean(user.banned_until && Date.parse(user.banned_until) > now.getTime());

export async function oneTimeSignIn(admin: AdminAuth, who: FirebaseIdentity, now = new Date()): Promise<OneTimeSignIn> {
  // First Google sign-in: a new, already confirmed account. The signup trigger
  // (handle_new_user) copies the name and photo and gives it the driver role.
  const { error: createError } = await admin.createUser({
    email: who.email,
    email_confirm: true,
    user_metadata: { full_name: who.name ?? undefined, avatar_url: who.picture ?? undefined },
    app_metadata: { firebase_uid: who.uid, signed_up_with: "google_firebase" },
  });
  const exists = createError && (createError.code === "email_exists" || createError.code === "user_already_exists" || /already (been )?registered|already exists/i.test(createError.message));
  if (createError && !exists) {
    console.error("[auth] createUser", createError);
    throw new BridgeError("ParkFee couldn't create your account. Try again in a minute.", 502);
  }

  let link = await magicLink(admin, who.email);
  if (banned(link.user, now)) throw new BridgeError(SUSPENDED, 403);

  if (exists && !link.user.email_confirmed_at) {
    const { error } = await admin.updateUserById(link.user.id, { password: unguessablePassword(), email_confirm: true });
    if (error) {
      console.error("[auth] secure unconfirmed account", error);
      throw new BridgeError("ParkFee couldn't open your account. Try again in a minute.", 502);
    }
    link = await magicLink(admin, who.email);
  }
  return { userId: link.user.id, tokenHash: link.tokenHash, type: link.type, created: !createError };
}
