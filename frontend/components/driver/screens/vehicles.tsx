"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import * as React from "react";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AnimatePresence, motion } from "framer-motion";
import { Car, MoreHorizontal, Pencil, Plus, ShieldCheck, Star, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAsync } from "@/driver/hooks/use-async";
import { VEHICLE_LABEL } from "@shared/driver/lib/labels";
import { vehicleFormSchema, type VehicleFormInput, type VehicleFormValues } from "@/driver/schemas";
import { errorMessage, vehicleService } from "@/driver/services";
import type { Vehicle } from "@shared/driver/types";
import { VEHICLE_TYPES } from "@shared/driver/types";
import { COLOURS, FUEL_LABELS, makesFor, modelsFor, type Fuel } from "@/content/vehicle-catalog";
import { formatPlateInput, plateHint, maskPlate } from "@shared/lib/plates";
import { safeNext } from "@/driver/lib/nav";
import { cn } from "@/lib/utils";
import { Car3D, CarThumb } from "../car3d";
import { PAINT } from "../car3d/spec";
import { SetupSteps } from "./auth";
import { AppHeader, Page } from "../shell";
import { Badge, Button, Card, CheckRow, EmptyState, ErrorState, Field, FormSection, Input, Segmented, Sheet, Skeleton, StickyBar } from "../ui";

export function VehiclesScreen() {
  const q = useAsync(() => vehicleService.list(), []);
  const [menu, setMenu] = useState<Vehicle | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Vehicle | null>(null);
  const [busy, setBusy] = useState(false);

  async function makeDefault(v: Vehicle) {
    setMenu(null);
    try { await vehicleService.setDefault(v.id); toast.success(`${maskPlate(v.registration_number)} is now your default`); q.reload(true); } catch (e) { toast.error(errorMessage(e)); }
  }
  async function remove(v: Vehicle) {
    setBusy(true);
    try { await vehicleService.remove(v.id); toast.success("Vehicle removed"); setConfirmDelete(null); q.reload(true); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  }

  return (
    <div>
      <AppHeader title="My vehicles" back="/profile" actions={<Button size="sm" asChild><Link href="/vehicles/new"><Plus />Add</Link></Button>} />
      <Page className="space-y-3 pt-3">
        {q.error ? <ErrorState message={q.error} onRetry={() => q.reload()} /> : q.loading ? [0, 1].map((i) => <Skeleton key={i} className="h-20" />) : !q.data?.length ? (
          <EmptyState icon={<Car />} title="No vehicles yet" description="Add your vehicle so owners know what's arriving and we only show spaces it fits." action={<Button asChild><Link href="/vehicles/new"><Plus />Add vehicle</Link></Button>} />
        ) : (
          <ul className="space-y-3">
            <AnimatePresence initial={false}>
              {q.data.map((v) => (
                <motion.li key={v.id} layout exit={{ opacity: 0, x: -20 }}>
                  <Card className="flex items-center gap-3 p-4">
                    <CarThumb vehicle={v} className="h-14 w-24 shrink-0 rounded-lg bg-muted/70 text-accent-text" />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 font-semibold tracking-[0.04em]">{maskPlate(v.registration_number)}{v.is_default && <Badge tone="success">Default</Badge>}</p>
                      <p className="truncate text-sm text-muted-foreground">{[v.make, v.model].filter(Boolean).join(" ") || VEHICLE_LABEL[v.type]}{v.colour ? ` · ${v.colour}` : ""} · {VEHICLE_LABEL[v.type]}</p>
                    </div>
                    <Button variant="ghost" size="icon" aria-label={`Options for ${maskPlate(v.registration_number)}`} onClick={() => setMenu(v)}><MoreHorizontal /></Button>
                  </Card>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </Page>
      <Sheet open={!!menu} onOpenChange={(o) => !o && setMenu(null)} title={menu ? maskPlate(menu.registration_number) : ""}>
        {menu && (
          <div className="grid gap-1">
            <Button variant="ghost" className="justify-start" asChild><Link href={`/vehicles/${menu.id}/edit`}><Pencil />Edit vehicle</Link></Button>
            {!menu.is_default && <Button variant="ghost" className="justify-start" onClick={() => makeDefault(menu)}><Star />Make default</Button>}
            <Button variant="ghost" className="justify-start text-destructive" onClick={() => { setConfirmDelete(menu); setMenu(null); }}><Trash2 />Remove</Button>
          </div>
        )}
      </Sheet>
      <Sheet open={!!confirmDelete} onOpenChange={(o) => !o && setConfirmDelete(null)} title="Remove this vehicle?" description={confirmDelete ? maskPlate(confirmDelete.registration_number) : undefined}
        footer={<div className="flex gap-2"><Button variant="outline" className="flex-1" onClick={() => setConfirmDelete(null)}>Keep</Button><Button variant="danger" className="flex-1" loading={busy} onClick={() => confirmDelete && remove(confirmDelete)}>Remove</Button></div>}>
        <p className="text-sm text-muted-foreground">Past bookings keep their vehicle details.</p>
      </Sheet>
    </div>
  );
}

/**
 * A number-plate-shaped field: white, black-edged, "IND" at the left as on an
 * Indian high-security plate. It stays white in dark mode, like a real plate.
 */
const PlateInput = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function PlateInput({ className, ...p }, ref) {
  return (
    <div className={cn("flex h-16 overflow-hidden rounded-xl bg-white text-[#15181b] shadow-[inset_0_0_0_2px_#22262a] transition-shadow focus-within:shadow-[inset_0_0_0_2px_#22262a,0_0_0_4px_color-mix(in_oklab,var(--primary)_30%,transparent)] has-[[aria-invalid=true]]:shadow-[inset_0_0_0_2px_var(--destructive)]", className)}>
      <span aria-hidden className="flex w-10 shrink-0 items-center justify-center border-r border-[#22262a]/15">
        <span className="-rotate-90 text-[11px] font-bold tracking-[0.12em] text-[#1d4fb8]">IND</span>
      </span>
      <input ref={ref} className="min-w-0 flex-1 bg-transparent px-4 text-[24px] font-semibold uppercase tracking-[0.14em] outline-none placeholder:font-medium placeholder:tracking-[0.1em] placeholder:text-[#8b9197] focus-visible:outline-none" {...p} />
    </div>
  );
});

export function VehicleFormScreen({ id }: { id?: string }) {
  const router = useRouter();
  const sp = useSearchParams();
  const next = safeNext(sp.get("next"), "/vehicles");
  const setup = sp.get("setup") === "1";
  const existing = useAsync(() => (id ? vehicleService.get(id) : Promise.resolve(null)), [id]);
  const form = useForm<VehicleFormInput, unknown, VehicleFormValues>({
    resolver: zodResolver(vehicleFormSchema),
    mode: "onTouched",
    defaultValues: { type: "hatchback", registration_number: "", make: "", model: "", colour: "", fuel: "", is_default: false },
  });
  useEffect(() => {
    const v = existing.data;
    if (v) form.reset({ type: v.type, registration_number: v.registration_number, make: v.make ?? "", model: v.model ?? "", colour: v.colour ?? "", fuel: v.fuel ?? "", is_default: v.is_default });
  }, [existing.data, form]);
  const type = form.watch("type");
  const make = form.watch("make") ?? "";
  const plate = form.watch("registration_number");
  const two = type === "two_wheeler";
  const [model, colour, fuel] = form.watch(["model", "colour", "fuel"]);
  const preview = useMemo(() => ({ type, make: make || null, model: model || null, colour: colour || null, fuel: (fuel || null) as Vehicle["fuel"] }), [type, make, model, colour, fuel]);
  const hint = plate ? plateHint(plate) : null;
  const errors = form.formState.errors;
  const summary = [[make, model].filter(Boolean).join(" ") || VEHICLE_LABEL[type], colour, fuel ? FUEL_LABELS[fuel as keyof typeof FUEL_LABELS] : null].filter(Boolean).join(", ");

  const submit = form.handleSubmit(async (v) => {
    try {
      if (id) await vehicleService.update(id, v);
      else await vehicleService.create(v);
      toast.success(id ? "Vehicle updated" : "Vehicle added");
      router.push(next);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  });

  if (existing.error) return <div><AppHeader title="Edit vehicle" back="/vehicles" /><Page><ErrorState message={existing.error} /></Page></div>;
  const action = id ? "Save changes" : "Add vehicle";
  return (
    <div className="pb-28 lg:pb-16">
      <AppHeader wide title={id ? "Edit vehicle" : setup ? "Add your vehicle" : "Add vehicle"} subtitle="We use its size to show only the spaces it fits." back={id ? "/vehicles" : true} />
      <Page wide className="pt-4">
        {setup && <div className="mb-6 max-w-md"><SetupSteps step={2} /></div>}
        <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-start lg:gap-8">
          {/* Live preview: the car as you describe it */}
          <div className="space-y-4 lg:sticky lg:top-24">
            <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-card">
              <Car3D vehicle={preview} className="aspect-[16/10] w-full" />
              <div className="flex items-center justify-between gap-3 border-t border-border px-5 py-4">
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-semibold">{summary}</p>
                  <p className="text-[13px] text-muted-foreground">{VEHICLE_LABEL[type]}</p>
                </div>
                {plate && <span className="shrink-0 rounded-md bg-white px-2 py-1 text-[13px] font-semibold uppercase tracking-[0.1em] text-[#15181b] shadow-[inset_0_0_0_1.5px_#22262a]">{id ? maskPlate(plate) : plate}</span>}
              </div>
            </div>
            <p className="hidden items-start gap-2 px-1 text-[13px] text-muted-foreground lg:flex"><ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />Owners see your plate as {plate && !id ? maskPlate(plate) : "KA •••• 1234"}, never the full number.</p>
          </div>

          <form id="vehicle-form" onSubmit={submit} className="space-y-5" noValidate>
            <FormSection title="What do you drive?" description="Pick the closest type. It decides which bays you're shown.">
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5" role="radiogroup" aria-label="Vehicle type">
                {VEHICLE_TYPES.map((t) => (
                  <button key={t} type="button" role="radio" aria-checked={type === t} onClick={() => form.setValue("type", t, { shouldDirty: true })}
                    className={cn("flex flex-col items-center gap-1.5 rounded-xl px-2 pb-2.5 pt-3 text-[13px] font-medium transition-[background-color,box-shadow,color]",
                      type === t ? "bg-accent-soft text-accent-text shadow-[inset_0_0_0_1.5px_var(--primary)]" : "bg-[var(--field)] text-foreground shadow-[inset_0_0_0_1px_var(--field-line)] hover:shadow-[inset_0_0_0_1px_var(--input)]")}>
                    <CarThumb vehicle={{ type: t, make: null, model: null, colour: colour || null }} className="h-9 w-16" />{VEHICLE_LABEL[t]}
                  </button>
                ))}
              </div>
              {errors.type && <p role="alert" className="mt-2 text-sm text-destructive">{errors.type.message}</p>}
            </FormSection>

            <FormSection title="Number plate" description="Owners use it to let you in at the gate.">
              {id ? (
                // Saved plates are only ever shown masked; changing one means adding the vehicle again.
                <Field label="Registration number" htmlFor="plate" hint="To change the plate, remove this vehicle and add it again.">
                  <PlateInput id="plate" value={plate ? maskPlate(plate) : ""} readOnly disabled />
                </Field>
              ) : (
                <Field label="Registration number" htmlFor="plate" error={errors.registration_number?.message} hint={hint ?? "As printed, like KA 05 MN 1234 or 22 BH 1234 AA."}>
                  <PlateInput id="plate" autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="KA 05 MN 1234" aria-invalid={!!errors.registration_number}
                    {...form.register("registration_number", { onChange: (e) => form.setValue("registration_number", formatPlateInput(e.target.value)) })} />
                </Field>
              )}
            </FormSection>

            <FormSection title="Make and model" description="With the model we check its exact length, width and height against each bay.">
              <div className="space-y-5">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Make" htmlFor="make" optional><Input id="make" list="makes" autoComplete="off" placeholder={two ? "Honda" : "Maruti Suzuki"} {...form.register("make")} /></Field>
                  <Field label="Model" htmlFor="model" optional><Input id="model" list="models" autoComplete="off" placeholder={two ? "Activa" : "Swift"} {...form.register("model")} /></Field>
                  <datalist id="makes">{makesFor(two).map((m) => <option key={m} value={m} />)}</datalist>
                  <datalist id="models">{modelsFor(make, two).map((m) => <option key={m.model} value={m.model} />)}</datalist>
                </div>
                <div className="space-y-2">
                  <p className="flex items-baseline justify-between text-sm font-medium" id="colour-label">Colour<span className="text-xs font-normal text-muted-foreground">{colour || "Optional"}</span></p>
                  <div role="radiogroup" aria-labelledby="colour-label" className="flex flex-wrap gap-2">
                    {COLOURS.map((c) => (
                      <button key={c} type="button" role="radio" aria-checked={colour === c} aria-label={c} title={c}
                        onClick={() => form.setValue("colour", colour === c ? "" : c, { shouldDirty: true })}
                        className={cn("size-8 rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/0.18)] transition-[box-shadow,transform] hover:scale-105", colour === c && "shadow-[inset_0_0_0_1px_rgb(0_0_0/0.18),0_0_0_2px_var(--card),0_0_0_4px_var(--primary)]")}
                        style={{ background: PAINT[c] }} />
                    ))}
                  </div>
                </div>
                <div className="space-y-2">
                  <p className="flex items-baseline justify-between text-sm font-medium" id="fuel-label">Fuel<span className="text-xs font-normal text-muted-foreground">{fuel ? "" : "Optional"}</span></p>
                  <Segmented label="Fuel" value={(fuel ?? "") as Fuel | ""} onChange={(f) => form.setValue("fuel", f, { shouldDirty: true })}
                    options={(Object.entries(FUEL_LABELS) as [Fuel, string][]).map(([k, l]) => ({ value: k, label: l }))} />
                </div>
              </div>
            </FormSection>

            <CheckRow {...form.register("is_default")}>
              <span className="font-medium">Use as my default vehicle</span>
              <span className="block text-[13px] text-muted-foreground">We'll pick it for you when you book.</span>
            </CheckRow>

            <div className="hidden items-center justify-end gap-3 pt-2 lg:flex">
              {setup && <Button variant="ghost" size="lg" asChild><Link href={next}>Skip for now</Link></Button>}
              <Button type="submit" size="lg" className="min-w-44" loading={form.formState.isSubmitting}>{action}</Button>
            </div>
          </form>
        </div>
      </Page>
      <StickyBar className="lg:hidden">
        {setup && <Button variant="ghost" size="lg" asChild><Link href={next}>Skip</Link></Button>}
        <Button form="vehicle-form" type="submit" block size="lg" loading={form.formState.isSubmitting}>{action}</Button>
      </StickyBar>
    </div>
  );
}
