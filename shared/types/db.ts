export type AppRole = "driver" | "host" | "admin";
export type AppMode = "driver" | "host";
export type VehicleClass = "two_wheeler" | "hatchback" | "sedan" | "suv" | "muv";

export interface Profile {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  avatar_url: string | null;
  active_mode: AppMode;
  driver_onboarded_at: string | null;
  host_onboarded_at: string | null;
  terms_accepted_at: string | null;
  terms_version: string | null;
  theme: "light" | "dark" | "system";
  profile_visibility: "public" | "bookings_only";
  deletion_requested_at: string | null;
  created_at: string;
}

export interface Vehicle {
  id: string;
  owner_id: string;
  vehicle_class: VehicleClass;
  registration_number: string;
  make_model: string;
  make: string | null;
  model: string | null;
  fuel_type: "petrol" | "diesel" | "cng" | "electric" | "hybrid" | null;
  colour: string | null;
  length_cm: number | null;
  width_cm: number | null;
  height_cm: number | null;
  is_ev: boolean;
  is_default: boolean;
  created_at: string;
}

export interface NotificationPreferences {
  user_id: string;
  push_enabled: boolean;
  email_enabled: boolean;
  sms_enabled: boolean;
  booking_alerts: boolean;
  payment_alerts: boolean;
  marketing: boolean;
  reminder_minutes: number[];
}

export interface HostRow {
  user_id: string;
  verification_status: "not_started" | "pending" | "approved" | "rejected";
  payout_account_status: "not_connected" | "pending" | "active" | "suspended";
  auto_accept: boolean;
  default_cancellation_policy: "flexible" | "moderate" | "strict";
  vacation_mode: boolean;
}

export const VEHICLE_CLASS_LABELS: Record<VehicleClass, string> = {
  two_wheeler: "Two-wheeler",
  hatchback: "Hatchback",
  sedan: "Sedan",
  suv: "SUV",
  muv: "MUV / MPV",
};
