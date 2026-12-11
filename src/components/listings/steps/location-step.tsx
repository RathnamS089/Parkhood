"use client";
import { useRef, useState } from "react";
import { Field, Input, Select } from "@/components/ui/input";
import { Notice } from "@/components/ui/misc";
import { PROPERTY_TYPES, locationSchema } from "@/lib/listing";
import { publicEnv } from "@/lib/env";
import { LocationPicker, type Pt } from "../location-picker";
import { NearbyLots } from "../nearby-lots";
import type { PublicLot } from "@/lib/osm-parking";
import { lotLabel } from "@/lib/osm-parking";
import { StepFooter } from "../step-footer";
import { useSaveStep, zodErrors } from "../use-save";
import type { WizardContext } from "../wizard";

export function LocationStep({ bundle, mapsKey, onMissing, lotPrefill }: WizardContext) {
  const p = bundle.property;
  const priv = bundle.priv;
  const { save, saving, errors, setErrors } = useSaveStep(p.id, onMissing);
  // A saved pin always wins; otherwise start on the real lot picked in the driver app, if any.
  const [pt, setPt] = useState<Pt | null>(priv?.lat != null ? { lat: priv.lat, lng: priv.lng } : lotPrefill ? { lat: lotPrefill.lat, lng: lotPrefill.lng } : null);
  const [lotId, setLotId] = useState<string | null>(priv?.lat == null ? lotPrefill?.lotId ?? null : null);
  const form = useRef<HTMLFormElement>(null);
  const DEFAULT_AREA: Pt = { lat: 12.9063, lng: 77.5855 };

  function pickLot(l: PublicLot) {
    setPt({ lat: l.lat, lng: l.lng });
    setLotId(l.id);
    // Fill the landmark with the lot's name, but never overwrite what the host typed.
    const landmark = form.current?.elements.namedItem("landmark") as HTMLInputElement | null;
    if (landmark && !landmark.value.trim()) landmark.value = lotLabel(l).slice(0, 120);
  }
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
    <form ref={form} onSubmit={submit} noValidate className="space-y-5">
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
          <Input id="landmark" name="landmark" defaultValue={priv?.landmark ?? (priv?.lat == null ? lotPrefill?.name ?? "" : "")} />
        </Field>
        <Field label="Pincode" htmlFor="pincode" error={errors.pincode}>
          <Input id="pincode" name="pincode" inputMode="numeric" maxLength={6} defaultValue={priv?.pincode ?? ""} autoComplete="postal-code" aria-invalid={!!errors.pincode} />
        </Field>
      </div>
      <div className="space-y-1.5">
        <p className="text-sm font-semibold">Pin the spot</p>
        <LocationPicker mapsKey={mapsKey} mapId={publicEnv.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID} value={pt} entrance={ent} onChange={(p) => { setPt(p); setLotId(null); }} onEntrance={setEnt} />
        {errors.pin && <p role="alert" className="text-xs text-destructive">{errors.pin}</p>}
      </div>
      <NearbyLots around={pt ?? DEFAULT_AREA} selectedId={lotId} onPick={pickLot} />
      <StepFooter step={1} saving={saving} />
    </form>
  );
}
