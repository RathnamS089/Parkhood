/**
 * identityService: the driver's licence and ID for bookings. The full ID
 * number is validated in the browser and cut to its last 4 characters before
 * it is sent or stored; the backend must apply the same reduction. No ID
 * images are collected.
 */
import { APP_MODE } from "@shared/driver/config";
import { toStoredDetails } from "@/driver/lib/identity";
import type { DriverDetails, DriverDetailsInput } from "@shared/driver/types";
import { ServiceError } from "./errors";
import { request } from "./http";
import { requireUserId } from "./mock/session";
import { latency, load, mutate } from "./mock/store";

export interface IdentityService {
  get(): Promise<DriverDetails | null>;
  save(input: DriverDetailsInput): Promise<DriverDetails>;
}

function reduce(input: DriverDetailsInput) {
  const r = toStoredDetails(input);
  if (!r.ok) throw new ServiceError(r.error, "validation", 422, { field: r.field });
  return r.value;
}

export const mockIdentity: IdentityService = {
  async get() {
    await latency(200);
    return load().driverDetails[requireUserId()] ?? null;
  },
  async save(input) {
    await latency(350);
    const uid = requireUserId();
    const value = { ...reduce(input), updated_at: new Date().toISOString() };
    mutate((s) => void (s.driverDetails[uid] = value));
    return value;
  },
};

export const sharedIdentity: IdentityService = {
  get: () => request<DriverDetails | null>("/driver/identity"),
  // Only the reduced form goes over the wire: { licence_number, id_type, id_last4 }.
  save: (input) => request<DriverDetails>("/driver/identity", { method: "PUT", body: reduce(input) }),
};

export const identityService: IdentityService = APP_MODE === "shared" ? sharedIdentity : mockIdentity;
