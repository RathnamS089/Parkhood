/**
 * The host pages' calls to the owner API (backend/routes/api/owner), signed in
 * with the session cookie. Same routes and JSON as the owner app uses with a
 * bearer token (apps/parkfee-owner/OWNER_API.md).
 */
export async function ownerApi<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/owner${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new Error(data?.message ?? "Something went wrong. Try again.");
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}
