"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Car, Check, FileCheck2, IdCard, Plus, Ruler, ShieldCheck, X } from "lucide-react";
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
import { CarThumb, FitPreview3D } from "../car3d";
import { ParkingPhoto } from "../parking-photo";
import { formatINR } from "@/driver/lib/money";
import { AppHeader } from "../shell";
import { Button, CheckRow, ErrorState, Field, FormSection, Input, Notice, Segmented, Skeleton, StickyBar } from "../ui";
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

  const idType = form.watch("id_type");
  const detailsOk = !!details.data && !editing;
  const status = !vehicle ? "Choose your vehicle" : fit && !fit.fits ? "This vehicle doesn't fit here" : !agreed ? "Accept the terms to continue" : "Next: pick your time";
  const ready = !!p && !!vehicle && !!fit?.fits && agreed;
  const checklist = [
    { label: "Vehicle chosen", done: !!vehicle },
    { label: fit && !fit.fits ? "Your vehicle doesn't fit here" : "Your vehicle fits the bay", done: !!fit?.fits, bad: !!fit && !fit.fits },
    { label: detailsOk ? "Licence and ID on file" : "Licence and ID", done: detailsOk },
    { label: "Terms accepted", done: agreed },
  ];

  return (
    <div className="pb-32 lg:pb-16">
      <AppHeader wide title="Booking details" subtitle={p?.title} back={`/parking/${id}?${tripToParams(trip)}`} />
      <div className="mx-auto max-w-6xl px-4 pt-4 md:px-6">
        <BookingSteps step={1} />
        <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-8">
          <div className="space-y-5">
            {/* Vehicle: registration number and type */}
            <FormSection title="Vehicle" icon={<Car />} description="So the owner knows what's arriving, and we can check it fits."
              action={<Link href={`/vehicles/new?next=${encodeURIComponent(here)}`} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium text-accent-text hover:bg-accent-soft"><Plus className="size-4" />Add</Link>}>
              {vehicles.loading ? <Skeleton className="h-20" /> : !vehicles.data?.length ? (
                <Notice title="Add your vehicle first">We need its registration number and type to check it fits. <Link className="font-medium text-accent-text underline" href={`/vehicles/new?next=${encodeURIComponent(here)}`}>Add vehicle</Link></Notice>
              ) : (
                <div role="radiogroup" aria-label="Vehicle" className="grid gap-2.5 sm:grid-cols-2">
                  {vehicles.data.map((v) => {
                    const on = v.id === picked.id;
                    return (
                      <button key={v.id} type="button" role="radio" aria-checked={on} onClick={() => setPicked({ id: v.id, type: v.type })}
                        className={cn("flex items-center gap-3 rounded-xl p-3 text-left transition-[background-color,box-shadow]", on ? "bg-accent-soft shadow-[inset_0_0_0_1.5px_var(--primary)]" : "bg-[var(--field)] shadow-[inset_0_0_0_1px_var(--field-line)] hover:shadow-[inset_0_0_0_1px_var(--input)]")}>
                        <CarThumb vehicle={v} className="h-11 w-[4.5rem] shrink-0" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-semibold">{v.make && v.model ? `${v.make} ${v.model}` : VEHICLE_LABEL[v.type]}</span>
                          <span className="block text-[13px] text-muted-foreground">{maskPlate(v.registration_number)}, {VEHICLE_LABEL[v.type].toLowerCase()}</span>
                        </span>
                        <span aria-hidden className={cn("grid size-5 shrink-0 place-items-center rounded-full", on ? "bg-primary text-primary-foreground" : "shadow-[inset_0_0_0_1.5px_var(--input)]")}>{on && <Check className="size-3" strokeWidth={3} />}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </FormSection>

            {/* Fit check */}
            {p && vehicle && fit && (
              <FormSection title="Does it fit?" icon={<Ruler />} aria-live="polite"
                description={fit.dims.source === "catalog" ? "From the model's published size." : fit.dims.source === "typical" ? `We used a typical ${VEHICLE_LABEL[vehicle.type].toLowerCase()} size. Add the make and model for an exact check.` : "From the size you entered."}>
                <div className="space-y-4">
                  {(() => {
                    const shown = fit.spaces.find((f) => f.fits) ?? fit.spaces[0];
                    return shown ? <FitPreview3D vehicle={vehicle} space={shown.space} entrance={p.entrance} fits={shown.fits} className="aspect-[16/9] w-full overflow-hidden rounded-xl" /> : null;
                  })()}
                  {fit.spaces.map(({ space, issues, fits }) => (
                    <div key={space.id} className="space-y-3">
                      <p className={cn("flex items-center gap-2 text-[15px] font-semibold", fits ? "text-accent-text" : "text-destructive")}>
                        <span aria-hidden className={cn("grid size-5 place-items-center rounded-full", fits ? "bg-primary text-primary-foreground" : "bg-destructive text-destructive-foreground")}>{fits ? <Check className="size-3" strokeWidth={3} /> : <X className="size-3" strokeWidth={3} />}</span>
                        {fits ? `Fits ${space.label}` : `Doesn't fit ${space.label}`}
                      </p>
                      <table className="w-full text-sm">
                        <thead><tr className="text-left text-[13px] text-muted-foreground"><th className="pb-1.5 font-normal" /><th className="pb-1.5 font-normal">Your vehicle</th><th className="pb-1.5 font-normal">Bay and gate</th></tr></thead>
                        <tbody className="tabular-nums [&_td]:border-t [&_td]:border-border [&_td]:py-2">
                          <tr><td className="text-muted-foreground">Length</td><td>{metres(fit.dims.length_cm)}</td><td>{metres(space.length_cm)}</td></tr>
                          <tr><td className="text-muted-foreground">Width</td><td>{metres(fit.dims.width_cm)}</td><td>{metres(space.width_cm)}, gate {metres(p.entrance.width_cm)}</td></tr>
                          <tr><td className="text-muted-foreground">Height</td><td>{metres(fit.dims.height_cm)}</td><td>{space.height_cm || p.entrance.height_cm ? metres(Math.min(space.height_cm ?? 9999, p.entrance.height_cm ?? 9999)) : "Open roof"}</td></tr>
                        </tbody>
                      </table>
                      {issues.length > 0 && <ul className="list-disc pl-5 text-sm text-destructive">{issues.map((i) => <li key={i}>{i}</li>)}</ul>}
                    </div>
                  ))}
                  <p className="text-[13px] text-muted-foreground">The gate needs 20 cm to spare on each side.</p>
                </div>
              </FormSection>
            )}

            {/* Licence + ID */}
            <FormSection title="Licence and ID" icon={<IdCard />} description="Checked for format. We keep only the last 4 characters of your ID, and no photos of documents.">
              {details.loading ? <Skeleton className="h-16" /> : details.data && !editing ? (
                <div className="flex items-center gap-3 rounded-xl bg-[var(--field)] p-4 shadow-[inset_0_0_0_1px_var(--field-line)]">
                  <ShieldCheck className="size-5 shrink-0 text-accent-text" />
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="font-medium">Licence {maskLicence(details.data.licence_number)}</p>
                    <p className="text-muted-foreground">{ID_LABEL[details.data.id_type]} ending {details.data.id_last4}</p>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => setEditing(true)}>Update</Button>
                </div>
              ) : (
                <div className="space-y-5">
                  <Field label="Driving licence number" htmlFor="licence" error={e.licence_number?.message} hint={details.data ? `On file: ${maskLicence(details.data.licence_number)}. Type the full number again to change it.` : "As printed on your licence, like KA01 20190012345."}>
                    <Input id="licence" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="KA01 20190012345" className="uppercase" aria-invalid={!!e.licence_number} {...form.register("licence_number")} />
                  </Field>
                  <div className="space-y-2">
                    <p className="text-sm font-medium" id="idtype-label">ID type</p>
                    <Segmented label="ID type" value={idType} onChange={(t) => form.setValue("id_type", t, { shouldDirty: true })} options={ID_TYPES.map((t) => ({ value: t, label: ID_LABEL[t].replace(" card", "") }))} />
                  </div>
                  <Field label={`${ID_LABEL[idType]} number`} htmlFor="id_number" error={e.id_number?.message} hint={ID_HINT[idType]}>
                    <Input id="id_number" autoComplete="off" autoCapitalize="characters" spellCheck={false} inputMode={idType === "aadhaar" ? "numeric" : "text"} aria-invalid={!!e.id_number} {...form.register("id_number")} />
                  </Field>
                  <p className="flex items-start gap-2 text-[13px] text-muted-foreground"><ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />The owner sees your licence masked, only to match you at the gate.</p>
                  {details.data && <button type="button" className="text-sm font-medium text-accent-text hover:underline" onClick={() => setEditing(false)}>Keep the saved details</button>}
                </div>
              )}
            </FormSection>

            {/* Owner's terms */}
            {p ? (
              <FormSection title={`${p.owner.first_name}'s terms`} icon={<FileCheck2 />} description={`Cancellation: ${p.cancellation_policy.summary}`}>
                <div className="max-h-60 space-y-2.5 overflow-y-auto rounded-xl bg-[var(--field)] p-4 text-sm leading-relaxed shadow-[inset_0_0_0_1px_var(--field-line)]" tabIndex={0} aria-label="Owner's terms">
                  <p className="text-muted-foreground">{p.description}</p>
                  <ol className="list-decimal space-y-1.5 pl-5">{p.site.terms.map((t) => <li key={t}>{t}</li>)}</ol>
                </div>
                <CheckRow className="-mx-3 mt-3" checked={agreed} onChange={(ev) => setAgreed(ev.target.checked)}>
                  I agree to {p.owner.first_name}'s terms above and ParkFee's <Link href="/legal/terms" className="text-accent-text underline underline-offset-2">booking terms</Link>.
                </CheckRow>
              </FormSection>
            ) : <Skeleton className="h-40" />}
          </div>

          {/* Summary: what you're booking and what's left to do */}
          <aside className="hidden lg:sticky lg:top-24 lg:block" aria-label="Booking summary">
            <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-card">
              {p ? (
                <>
                  <div className="aspect-[16/9] bg-muted"><ParkingPhoto photo={p.cover_photo} sizes="360px" /></div>
                  <div className="space-y-1 p-5 pb-4">
                    <p className="text-[17px] font-semibold leading-snug">{p.title}</p>
                    <p className="text-sm text-muted-foreground">{p.approx_area}</p>
                    <p className="pt-1 text-sm"><span className="text-[17px] font-semibold">{formatINR(p.hourly_paise)}</span><span className="text-muted-foreground"> an hour</span></p>
                  </div>
                </>
              ) : <Skeleton className="m-5 h-40" />}
              <ul className="space-y-2.5 border-t border-border px-5 py-4 text-sm">
                {checklist.map((c) => (
                  <li key={c.label} className={cn("flex items-center gap-2.5", c.bad ? "text-destructive" : c.done ? "text-foreground" : "text-muted-foreground")}>
                    <span aria-hidden className={cn("grid size-[18px] shrink-0 place-items-center rounded-full", c.bad ? "bg-destructive text-destructive-foreground" : c.done ? "bg-primary text-primary-foreground" : "shadow-[inset_0_0_0_1.5px_var(--input)]")}>
                      {c.bad ? <X className="size-2.5" strokeWidth={3.5} /> : c.done && <Check className="size-2.5" strokeWidth={3.5} />}
                    </span>
                    {c.label}<span className="sr-only">{c.done ? ", done" : ", to do"}</span>
                  </li>
                ))}
              </ul>
              <div className="space-y-2 border-t border-border p-5">
                <Button size="lg" block onClick={next} loading={busy} disabled={!ready}>Continue</Button>
                <p className="text-center text-[13px] text-muted-foreground">{ready ? "Next you pick your time. Nothing is charged yet." : status}</p>
              </div>
            </div>
          </aside>
        </div>
      </div>

      <StickyBar className="lg:hidden">
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">{status}</p>
        <Button size="lg" onClick={next} loading={busy} disabled={!ready}>Continue</Button>
      </StickyBar>
    </div>
  );
}
