import { handle, preflight } from "@backend/lib/owner-link/http";
import { linkVersion } from "@backend/lib/owner-link/store";

/** Cheap poll for both apps: `{ epoch, version }` changes whenever anything in the link does. */
export const GET = (req: Request) => handle(req, null, () => linkVersion());
export const OPTIONS = preflight;
