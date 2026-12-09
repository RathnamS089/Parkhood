/** Error every service throws, whatever the adapter. UI shows `message`. */
export class ServiceError extends Error {
  constructor(
    message: string,
    public code: "unauthenticated" | "forbidden" | "not_found" | "conflict" | "validation" | "unavailable" | "network" | "unknown" = "unknown",
    public status = 400,
    public details?: unknown,
  ) {
    super(message);
    this.name = "ServiceError";
  }
}

export const isServiceError = (e: unknown): e is ServiceError => e instanceof ServiceError;

export function errorMessage(e: unknown, fallback = "Something went wrong. Please try again.") {
  if (e instanceof ServiceError) return e.message;
  if (e instanceof Error && e.message) return e.message;
  return fallback;
}
