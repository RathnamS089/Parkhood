"use client";
import { Field, Input, Select } from "@/components/ui/input";
import { VEHICLE_CLASS_LABELS, type Vehicle, type VehicleClass } from "@/types/db";

/** Shared vehicle form fields; field names are prefixed so they can nest in other forms. */
export function VehicleFields({
  prefix = "",
  errors = {},
  defaults,
}: {
  prefix?: string;
  errors?: Record<string, string | undefined>;
  defaults?: Partial<Vehicle>;
}) {
  const n = (k: string) => `${prefix}${k}`;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Vehicle type" htmlFor={n("vehicle_class")} error={errors.vehicle_class}>
        <Select id={n("vehicle_class")} name={n("vehicle_class")} defaultValue={defaults?.vehicle_class ?? "hatchback"}>
          {(Object.keys(VEHICLE_CLASS_LABELS) as VehicleClass[]).map((k) => (
            <option key={k} value={k}>{VEHICLE_CLASS_LABELS[k]}</option>
          ))}
        </Select>
      </Field>
      <Field label="Registration number" htmlFor={n("registration_number")} error={errors.registration_number}>
        <Input id={n("registration_number")} name={n("registration_number")} placeholder="KA05MN1234" autoCapitalize="characters"
          defaultValue={defaults?.registration_number} aria-invalid={!!errors.registration_number} required />
      </Field>
      <Field label="Make and model" htmlFor={n("make_model")} error={errors.make_model}>
        <Input id={n("make_model")} name={n("make_model")} placeholder="Maruti Swift" defaultValue={defaults?.make_model}
          aria-invalid={!!errors.make_model} required />
      </Field>
      <label className="flex items-center gap-2 self-end pb-3 text-sm">
        <input type="checkbox" name={n("is_ev")} defaultChecked={defaults?.is_ev} className="size-4 accent-[var(--accent)]" />
        Electric vehicle
      </label>
      <details className="sm:col-span-2">
        <summary className="cursor-pointer text-sm text-muted-foreground">Dimensions (optional, helps match tight spaces)</summary>
        <div className="mt-3 grid grid-cols-3 gap-3">
          {(["length_cm", "width_cm", "height_cm"] as const).map((k) => (
            <Field key={k} label={`${k.split("_")[0][0].toUpperCase()}${k.split("_")[0].slice(1)} (cm)`} htmlFor={n(k)} error={errors[k]}>
              <Input id={n(k)} name={n(k)} type="number" inputMode="numeric" defaultValue={defaults?.[k] ?? ""} />
            </Field>
          ))}
        </div>
      </details>
    </div>
  );
}

export function readVehicle(fd: FormData, prefix = "") {
  const g = (k: string) => fd.get(`${prefix}${k}`);
  return {
    vehicle_class: String(g("vehicle_class") ?? ""),
    registration_number: String(g("registration_number") ?? ""),
    make_model: String(g("make_model") ?? ""),
    length_cm: g("length_cm") ? String(g("length_cm")) : null,
    width_cm: g("width_cm") ? String(g("width_cm")) : null,
    height_cm: g("height_cm") ? String(g("height_cm")) : null,
    is_ev: g("is_ev") === "on",
  };
}
