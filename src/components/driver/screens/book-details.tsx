"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check, FileCheck2, IdCard, Plus, Ruler, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import { useAsync } from "@/driver/hooks/use-async";
import { checkFit, metres } from "@/driver/lib/fit";
import { ID_HINT, ID_LABEL, maskLicence } from "@/driver/lib/identity";
import { VEHICLE_LABEL } from "@/driver/lib/labels";
import { tripFromParams, tripToParams } from "@/driver/lib/trip";
import { driverDetailsSchema, type DriverDetailsForm } from "@/driver/schemas";
import { errorMessage, identityService, parkingService, vehicleService } from "@/driver/services";
import { ID_TYPES, type VehicleType } from "@/driver/types";
import { cn } from "@/lib/utils";
import { FitPreview3D } from "../car3d";
import { AppHeader } from "../shell";
import { VehicleChips } from "../trip-controls";
import { Button, Card, ErrorState, Field, Input, Notice, Select, Skeleton, StickyBar } from "../ui";
import { maskPlate } from "@/lib/plates";

/** "1 Details · 2 Time · 3 Pay" from the wireframe's flow. */
export function BookingSteps({ step }: { step: 1 | 2 | 3 }) {
  const steps = ["Details", "Time", "Pay"];
  return (
    <ol className="flex items-center gap-2 text-xs font-medium" aria-label="Booking steps">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-2" aria-current={i + 1 === step ? "step" : undefined}>
          <span className={cn("flex size-5 items-center justify-center rounded-full", i + 1 < step ? "bg-primary text-primary-foreground" : i + 1 === step ? "bg-foreground text-background" : "bg-muted text-muted-foreground")}>
            {i + 1 < step ? <Check className="size-3" /> : i + 1}
          </span>
          <span className={i + 1 === step ? "text-foreground" : "text-muted-foreground"}>{s}</span>
          {i < steps.length - 1 && <span className="h-px w-5 bg-border" />}
        </li>
      ))}
    </ol>
  );
}

/**
 * Step 1 of booking: who is parking what. Registration number and vehicle
 * type come from the driver's vehicles; licence and ID are checked for format
 * (only the ID's last 4 are kept); the car's size is checked against the bay;
 * and the owner's terms must be accepted.
 */
export function BookDetailsScreen({ id }: { id: string }) {
  const router = useRouter();
  const sp = useSearchParams();
  const trip = useMemo(() => tripFromParams(new URLSearchParams(sp.toString())), [sp]);
  const parking = useAsync(() => parkingService.get(id), [id]);
  const vehicles = useAsync(() => vehicleService.list(), []);
  const details = useAsync(() => identityService.get(), []);
  const [picked, setPicked] = useState<{ id: string | null; type: VehicleType | null }>({ id: trip.vehicleId, type: trip.vehicleType });
  const [editing, setEditing] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const form = useForm<DriverDetailsForm>({ resolver: zodResolver(driverDetailsSchema), defaultValues: { licence_number: "", id_type: "aadhaar", id_number: "" } });

  useEffect(() => {
    if (!picked.id && vehicles.data?.length) {
      const v = vehicles.data.find((x) => x.is_default) ?? vehicles.data[0];
      // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs local state from loaded data / props
      setPicked({ id: v.id, type: v.type });
    }
  }, [vehicles.data, picked.id]);
  useEffect(() => {
    if (details.data === null) setEditing(true); // nothing on file yet
    // The full licence number is never put back on screen: updating means typing it again.
    if (details.data) form.reset({ licence_number: "", id_type: details.data.id_type, id_number: "" });
  }, [details.data, form]);

  const p = parking.data;
  const vehicle = vehicles.data?.find((v) => v.id === picked.id) ?? null;
  const fit = p && vehicle ? checkFit(vehicle, p.site.spaces, p.entrance) : null;
  const here = `/parking/${id}/book?${tripToParams(trip)}`;
  const e = form.formState.errors;

  async function next() {
    if (!p || !vehicle || !fit?.fits) return;
    if (!agreed) return toast.error(`Please accept ${p.owner.first_name}'s terms first.`);
    setBusy(true);
    try {
      if (editing) {
        const ok = await form.trigger();
        if (!ok) { setBusy(false); return; }
        await identityService.save(form.getValues());
        toast.success("Licence and ID saved", { description: "We keep only the last 4 characters of your ID." });
      }
      router.push(`/parking/${id}/availability?${tripToParams({ ...trip, vehicleId: vehicle.id, vehicleType: vehicle.type }, { terms: p.site.terms_version })}`);
    } catch (err) {
      const field = (err as { details?: { field?: keyof DriverDetailsForm } }).details?.field;
      if (field) form.setError(field, { message: errorMessage(err) }); else toast.error(errorMessage(err));
      setBusy(false);
    }
  }

  if (parking.error) return <div><AppHeader title="Booking details" back /><div className="mx-auto max-w-3xl p-4"><ErrorState message={parking.error} onRetry={() => parking.reload()} /></div></div>;

  return (
    <div className="pb-32">
      <AppHeader title="Booking details" subtitle={p?.title} back={`/parking/${id}?${tripToParams(trip)}`} />
      <div className="mx-auto max-w-3xl space-y-5 px-4 pt-4 md:px-6">
        <BookingSteps step={1} />

        {/* Vehicle: registration number and type */}
        <section className="space-y-2" aria-labelledby="veh-h">
          <div className="flex items-center justify-between"><h2 id="veh-h" className="font-semibold">Vehicle</h2><Link href={`/vehicles/new?next=${encodeURIComponent(here)}`} className="inline-flex items-center gap-1 text-sm font-medium text-accent-text"><Plus className="size-4" />Add vehicle</Link></div>
          {vehicles.loading ? <Skeleton className="h-10" /> : !vehicles.data?.length ? (
            <Notice title="Add your vehicle first">We need its registration number and type to check it fits. <Link className="font-medium text-accent-text underline" href={`/vehicles/new?next=${encodeURIComponent(here)}`}>Add vehicle</Link></Notice>
          ) : <VehicleChips vehicles={vehicles.data} value={picked.id} type={picked.type} onChange={setPicked} />}
          {vehicle && (
            <dl className="grid grid-cols-2 gap-3 rounded-xl bg-muted/60 p-3 text-sm">
              <div><dt className="text-muted-foreground">Registration no.</dt><dd className="font-mono font-medium">{maskPlate(vehicle.registration_number)}</dd></div>
              <div><dt className="text-muted-foreground">Vehicle type</dt><dd className="font-medium">{VEHICLE_LABEL[vehicle.type]}{vehicle.make ? ` · ${vehicle.make} ${vehicle.model ?? ""}` : ""}</dd></div>
            </dl>
          )}
        </section>

        {/* Fit check */}
        {p && vehicle && fit && (
          <Card className="space-y-3 p-4" aria-live="polite">
            <h2 className="flex items-center gap-2 font-semibold"><Ruler className="size-4 text-accent-text" />Does it fit?</h2>
            {(() => {
              const shown = fit.spaces.find((f) => f.fits) ?? fit.spaces[0];
              return shown ? <FitPreview3D vehicle={vehicle} space={shown.space} entrance={p.entrance} fits={shown.fits} className="aspect-[16/10] w-full" /> : null;
            })()}
            {fit.spaces.map(({ space, issues, fits }) => (
              <div key={space.id} className="space-y-2">
                <p className={cn("flex items-center gap-2 text-sm font-medium", fits ? "text-accent-text" : "text-destructive")}>
                  {fits ? <Check className="size-4" /> : <X className="size-4" />}{fits ? `Fits ${space.label}` : `Doesn't fit ${space.label}`}
                </p>
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-muted-foreground"><th className="font-normal" /><th className="font-normal">Your vehicle</th><th className="font-normal">Bay / gate</th></tr></thead>
                  <tbody>
                    <tr><td className="py-1 text-muted-foreground">Length</td><td>{metres(fit.dims.length_cm)}</td><td>{metres(space.length_cm)}</td></tr>
                    <tr><td className="py-1 text-muted-foreground">Width</td><td>{metres(fit.dims.width_cm)}</td><td>{metres(space.width_cm)} · gate {metres(p.entrance.width_cm)}</td></tr>
                    <tr><td className="py-1 text-muted-foreground">Height</td><td>{metres(fit.dims.height_cm)}</td><td>{space.height_cm || p.entrance.height_cm ? metres(Math.min(space.height_cm ?? 9999, p.entrance.height_cm ?? 9999)) : "Open roof"}</td></tr>
                  </tbody>
                </table>
                {issues.length > 0 && <ul className="list-disc pl-5 text-sm text-destructive">{issues.map((i) => <li key={i}>{i}</li>)}</ul>}
              </div>
            ))}
            <p className="text-xs text-muted-foreground">
              {fit.dims.source === "catalog" ? "Vehicle size from the model's published dimensions." : fit.dims.source === "typical" ? `We don't know this vehicle's model, so we used a typical ${VEHICLE_LABEL[vehicle.type].toLowerCase()} size. Add the make and model for an exact check.` : "Vehicle size you entered."} The gate needs 20 cm to spare.
            </p>
          </Card>
        )}

        {/* Licence + ID */}
        <section className="space-y-3" aria-labelledby="id-h">
          <h2 id="id-h" className="flex items-center gap-2 font-semibold"><IdCard className="size-4 text-accent-text" />Licence and ID</h2>
          {details.loading ? <Skeleton className="h-16" /> : details.data && !editing ? (
            <Card className="flex items-center gap-3 p-4">
              <ShieldCheck className="size-5 shrink-0 text-accent-text" />
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-medium">Licence {maskLicence(details.data.licence_number)}</p>
                <p className="text-muted-foreground">{ID_LABEL[details.data.id_type]} ending {details.data.id_last4}</p>
              </div>
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>Update</Button>
            </Card>
          ) : (
            <Card className="space-y-4 p-4">
              <Field label="Driving licence number" htmlFor="licence" error={e.licence_number?.message} hint={details.data ? `On file: ${maskLicence(details.data.licence_number)}. Type the full number again to change it.` : "As printed on your licence, e.g. KA01 20190012345"}>
                <Input id="licence" autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-invalid={!!e.licence_number} {...form.register("licence_number")} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-[180px_1fr]">
                <Field label="ID type" htmlFor="id_type">
                  <Select id="id_type" {...form.register("id_type")}>{ID_TYPES.map((t) => <option key={t} value={t}>{ID_LABEL[t]}</option>)}</Select>
                </Field>
                <Field label="ID number" htmlFor="id_number" error={e.id_number?.message} hint={ID_HINT[form.watch("id_type")]}>
                  <Input id="id_number" autoComplete="off" autoCapitalize="characters" spellCheck={false} inputMode={form.watch("id_type") === "aadhaar" ? "numeric" : "text"} aria-invalid={!!e.id_number} {...form.register("id_number")} />
                </Field>
              </div>
              <p className="flex items-start gap-2 text-xs text-muted-foreground"><ShieldCheck className="mt-0.5 size-3.5 shrink-0" />We check the format and keep only the last 4 characters of your ID. The owner sees your licence masked, to match you at the gate. No photos of documents.</p>
              {details.data && <button type="button" className="text-sm font-medium text-accent-text" onClick={() => setEditing(false)}>Keep the saved details</button>}
            </Card>
          )}
        </section>

        {/* Owner's terms */}
        {p ? (
          <section className="space-y-3" aria-labelledby="terms-h">
            <h2 id="terms-h" className="flex items-center gap-2 font-semibold"><FileCheck2 className="size-4 text-accent-text" />{p.owner.first_name}'s terms</h2>
            <Card className="max-h-64 space-y-2 overflow-y-auto p-4 text-sm" tabIndex={0} aria-label="Owner's terms">
              <p className="text-muted-foreground">{p.description}</p>
              <ol className="list-decimal space-y-1.5 pl-5">{p.site.terms.map((t) => <li key={t}>{t}</li>)}</ol>
              <p className="text-xs text-muted-foreground">Cancellation: {p.cancellation_policy.summary}</p>
            </Card>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-3 text-sm">
              <input type="checkbox" className="mt-0.5 size-5 accent-[var(--primary)]" checked={agreed} onChange={(ev) => setAgreed(ev.target.checked)} />
              <span>I agree to {p.owner.first_name}'s terms above and ParkFee's <Link href="/legal/terms" className="text-accent-text underline">booking terms</Link>.</span>
            </label>
          </section>
        ) : <Skeleton className="h-40" />}
      </div>

      <StickyBar>
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">
          {!vehicle ? "Choose your vehicle" : fit && !fit.fits ? "This vehicle doesn't fit here" : !agreed ? "Accept the terms to continue" : "Next: pick your time"}
        </p>
        <Button size="lg" onClick={next} loading={busy} disabled={!p || !vehicle || !fit?.fits || !agreed}>Continue</Button>
      </StickyBar>
    </div>
  );
}
