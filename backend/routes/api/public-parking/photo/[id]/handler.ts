import { serverEnv } from "@backend/lib/env.server";
import { MAPILLARY_GRAPH } from "@shared/lib/public-lots";
import { fail } from "@backend/lib/payments/route-helpers";
import { rateLimit } from "@backend/lib/rate-limit";

// Mapillary's picture links are signed and expire, so the table keeps only the
// image id and this route swaps it for a fresh link, cached for a while.
const TTL_MS = 30 * 60_000;
const cache = new Map<string, { at: number; url: string }>();

/**
 * A public lot's street photo: redirects to Mapillary's 1024 px thumbnail.
 * Needs MAPILLARY_ACCESS_TOKEN on the server; without it, 404 and the app
 * shows the lot without a photo.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,30}$/.test(id)) return fail(404, "No such photo", "not_found");
  const token = serverEnv.MAPILLARY_ACCESS_TOKEN;
  if (!token) return fail(404, "Street photos aren't set up", "not_configured");
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!rateLimit(`lot-photo:${ip}`, 120).ok) return fail(429, "Too many requests, slow down a little", "rate_limited");

  let hit = cache.get(id);
  if (!hit || Date.now() - hit.at > TTL_MS) {
    try {
      const res = await fetch(`${MAPILLARY_GRAPH}/${id}?fields=thumb_1024_url`, {
        headers: { Authorization: `OAuth ${token}` },
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) return fail(404, "Photo not found", "not_found");
      const url = ((await res.json()) as { thumb_1024_url?: string }).thumb_1024_url;
      if (!url || !url.startsWith("https://")) return fail(404, "Photo not found", "not_found");
      hit = { at: Date.now(), url };
      cache.set(id, hit);
      if (cache.size > 2000) cache.delete(cache.keys().next().value!);
    } catch {
      return fail(502, "Couldn't reach Mapillary", "upstream");
    }
  }
  return new Response(null, { status: 302, headers: { location: hit.url, "cache-control": "public, max-age=1500" } });
}
