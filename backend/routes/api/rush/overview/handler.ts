import { findListing } from "@shared/mock/slots";
import { rushRuntime } from "@backend/lib/rush/server";
import { err, isShared, ok } from "@backend/lib/rush/http";

/**
 * Mock mode: every rush line on this server, read-only, for the admin space's
 * live view (place in line counts, holds with their ticket label, recent
 * events; no driver ids). Shared mode reads the lines through /api/admin/live.
 */
export async function GET() {
  if (isShared) return err(404, "Not found");
  const lines = rushRuntime().engine.overview().map((l) => ({ ...l, listing_title: findListing(l.parking_id)?.title ?? "Unknown space" }));
  return ok({ lines }, { headers: { "Cache-Control": "no-store" } });
}
