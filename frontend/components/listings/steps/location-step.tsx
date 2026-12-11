"use client";
import { useState } from "react";
import { Field, Input, Select } from "@/components/ui/input";
import { Notice } from "@/components/ui/misc";
import { PROPERTY_TYPES, locationSchema } from "@shared/lib/listing";
import { publicEnv } from "@shared/lib/env";
import { LocationPicker, type Pt } from "../location-picker";
import { StepFooter } from "../step-footer";
import { useSaveStep, zodErrors } from "../use-save";
import type { WizardContext } from "../wizard";

export function LocationStep({ bundle, mapsKey, onMissing }: WizardContext) {
  const p = bundle.property;
  const priv = bundle.priv;
  const { save, saving, errors, setErrors } = useSaveStep(p.id, onMissing);
  const [pt, setPt] = useState<Pt | null>(priv?.lat != null ? { lat: priv.lat, lng: priv.lng } : null);
  const [ent, setEnt] = useState<Pt | null>(priv?.entrance_lat != null ? { lat: priv.entrance_lat, lng: priv.entrance_lng } : null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const data = {
      property_type: f.get("property_type"), locality: f.get("locality"), address_line: f.get("address_line"),
      landmark: f.get("landmark"), pincode: f.get("pincode"),
      lat: pt?.lat, lng: pt?.lng, entrance_lat: ent?.lat ?? null, entrance_lng: ent?.lng ?? null,
    };
    const parsed = locationSchema.safeParse(data);
    if (!parsed.success) {
      const errs = zodErrors(parsed.error.issues);
      if (errs.lat || errs.lng) errs.pin = pt ? "That pin is outside Bengaluru" : "Place the parking spot pin";
      return setErrors(errs);
    }
    await save({ step: "location", data: parsed.data }, 2);
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <Notice title="Only you, our team and drivers with a paid booking see the exact address.">
        Everyone else sees an area about 150 m wide, so your home isn't pinpointed.
      </Notice>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Property type" htmlFor="property_type">
          <Select id="property_type" name="property_type" defaultValue={p.property_type}>
            {Object.entries(PROPERTY_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
        <Field label="Locality" htmlFor="locality" error={errors.locality} hint="Shown publicly, e.g. JP Nagar 6th Phase">
          <Input id="locality" name="locality" defaultValue={p.locality ?? ""} aria-invalid={!!errors.locality} />
        </Field>
      </div>
      <Field label="Full address" htmlFor="address_line" error={errors.address_line}>
        <Input id="address_line" name="address_line" defaultValue={priv?.address_line ?? ""} autoComplete="street-address" aria-invalid={!!errors.address_line} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Landmark (optional)" htmlFor="landmark" error={errors.landmark}>
          <Input id="landmark" name="landmark" defaultValue={priv?.landmark ?? ""} />
        </Field>
        <Field label="Pincode" htmlFor="pincode" error={errors.pincode}>
          <Input id="pincode" name="pincode" inputMode="numeric" maxLength={6} defaultValue={priv?.pincode ?? ""} autoComplete="postal-code" aria-invalid={!!errors.pincode} />
        </Field>
      </div>
      <div className="space-y-1.5">
        <p className="text-sm font-semibold">Pin the spot</p>
        <LocationPicker mapsKey={mapsKey} mapId={publicEnv.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID} value={pt} entrance={ent} onChange={setPt} onEntrance={setEnt} />
        {errors.pin && <p role="alert" className="text-xs text-destructive">{errors.pin}</p>}
      </div>
      <StepFooter step={1} saving={saving} />
    </form>
  );
}
