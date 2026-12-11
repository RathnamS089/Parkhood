/** vehicleService: the driver's vehicles. Plates are validated with the Indian plate rules in lib/plates.ts. */
import { APP_MODE } from "@shared/driver/config";
import { parsePlate } from "@shared/lib/plates";
import type { Vehicle, VehicleInput } from "@shared/driver/types";
import { ServiceError } from "./errors";
import { request } from "./http";
import { requireUserId } from "./mock/session";
import { latency, load, mutate, uuid } from "./mock/store";

export interface VehicleService {
  list(): Promise<Vehicle[]>;
  get(id: string): Promise<Vehicle>;
  create(input: VehicleInput): Promise<Vehicle>;
  update(id: string, input: Partial<VehicleInput>): Promise<Vehicle>;
  remove(id: string): Promise<void>;
  setDefault(id: string): Promise<void>;
}

function cleanPlateOrThrow(raw: string) {
  const p = parsePlate(raw);
  if (!p.ok) throw new ServiceError(p.error, "validation", 422);
  return p.plate.canonical;
}

const strip = ({ owner_id: _o, ...v }: Vehicle & { owner_id: string }): Vehicle => v;

export const mockVehicles: VehicleService = {
  async list() {
    await latency(250);
    const uid = requireUserId();
    return load().vehicles.filter((v) => v.owner_id === uid).sort((a, b) => Number(b.is_default) - Number(a.is_default)).map(strip);
  },
  async get(id) {
    await latency(200);
    const uid = requireUserId();
    const v = load().vehicles.find((x) => x.id === id && x.owner_id === uid);
    if (!v) throw new ServiceError("Vehicle not found.", "not_found", 404);
    return strip(v);
  },
  async create(input) {
    await latency(400);
    const uid = requireUserId();
    const plate = cleanPlateOrThrow(input.registration_number);
    return mutate((s) => {
      if (s.vehicles.some((v) => v.owner_id === uid && v.registration_number === plate)) throw new ServiceError("You've already added this vehicle.", "conflict", 409);
      const mine = s.vehicles.filter((v) => v.owner_id === uid);
      const isDefault = input.is_default || mine.length === 0;
      if (isDefault) mine.forEach((v) => (v.is_default = false));
      const v = { ...input, registration_number: plate, is_default: isDefault, id: uuid(), owner_id: uid, created_at: new Date().toISOString() };
      s.vehicles.push(v);
      return strip(v);
    });
  },
  async update(id, input) {
    await latency(350);
    const uid = requireUserId();
    return mutate((s) => {
      const v = s.vehicles.find((x) => x.id === id && x.owner_id === uid);
      if (!v) throw new ServiceError("Vehicle not found.", "not_found", 404);
      const plate = input.registration_number ? cleanPlateOrThrow(input.registration_number) : v.registration_number;
      if (s.vehicles.some((o) => o.owner_id === uid && o.id !== id && o.registration_number === plate)) throw new ServiceError("You've already added this vehicle.", "conflict", 409);
      if (input.is_default) s.vehicles.filter((o) => o.owner_id === uid).forEach((o) => (o.is_default = false));
      Object.assign(v, { ...input, registration_number: plate, is_default: input.is_default ?? v.is_default });
      return strip(v);
    });
  },
  async remove(id) {
    await latency(300);
    const uid = requireUserId();
    mutate((s) => {
      const v = s.vehicles.find((x) => x.id === id && x.owner_id === uid);
      if (!v) throw new ServiceError("Vehicle not found.", "not_found", 404);
      if (s.bookings.some((b) => b.vehicle.id === id && ["confirmed", "active", "payment_pending", "pending_approval"].includes(b.status))) {
        throw new ServiceError("This vehicle has an upcoming or active booking.", "conflict", 409);
      }
      s.vehicles = s.vehicles.filter((x) => x.id !== id);
      const mine = s.vehicles.filter((x) => x.owner_id === uid);
      if (v.is_default && mine[0]) mine[0].is_default = true;
    });
  },
  async setDefault(id) {
    await this.update(id, { is_default: true });
  },
};

export const sharedVehicles: VehicleService = {
  list: () => request<Vehicle[]>("/driver/vehicles"),
  get: (id) => request<Vehicle>(`/driver/vehicles/${id}`),
  create: (input) => request<Vehicle>("/driver/vehicles", { method: "POST", body: input }),
  update: (id, input) => request<Vehicle>(`/driver/vehicles/${id}`, { method: "PATCH", body: input }),
  async remove(id) {
    await request(`/driver/vehicles/${id}`, { method: "DELETE" });
  },
  async setDefault(id) {
    await request(`/driver/vehicles/${id}`, { method: "PATCH", body: { is_default: true } });
  },
};

export const vehicleService: VehicleService = APP_MODE === "shared" ? sharedVehicles : mockVehicles;
