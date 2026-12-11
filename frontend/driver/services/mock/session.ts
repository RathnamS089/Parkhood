import { ServiceError } from "../errors";
import { load } from "./store";

/** The mock equivalent of the backend reading the JWT: no session, no data. */
export function requireUserId() {
  const id = load().sessionUserId;
  if (!id) throw new ServiceError("Please sign in to continue.", "unauthenticated", 401);
  return id;
}
