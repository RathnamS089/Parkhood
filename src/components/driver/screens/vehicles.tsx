"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AnimatePresence, motion } from "framer-motion";
import { Car, MoreHorizontal, Pencil, Plus, Star, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAsync } from "@/driver/hooks/use-async";
import { VEHICLE_LABEL } from "@/driver/lib/labels";
import { vehicleFormSchema, type VehicleFormInput, type VehicleFormValues } from "@/driver/schemas";
import { errorMessage, vehicleService } from "@/driver/services";
import type { Vehicle } from "@/driver/types";
import { VEHICLE_TYPES } from "@/driver/types";
import { COLOURS, FUEL_LABELS, makesFor, modelsFor } from "@/content/vehicle-catalog";
import { formatPlateInput, plateHint, maskPlate } from "@/lib/plates";
import { safeNext } from "@/driver/lib/nav";
import { cn } from "@/lib/utils";
import { Car3D, CarThumb } from "../car3d";
import { AppHeader, Page } from "../shell";
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, Select, Sheet, Skeleton, StickyBar } from "../ui";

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
                      <p className="flex items-center gap-2 font-semibold font-mono">{maskPlate(v.registration_number)}{v.is_default && <Badge tone="success">Default</Badge>}</p>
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

export function VehicleFormScreen({ id }: { id?: string }) {
  const router = useRouter();
  const sp = useSearchParams();
  const next = safeNext(sp.get("next"), "/vehicles");
  const existing = useAsync(() => (id ? vehicleService.get(id) : Promise.resolve(null)), [id]);
  const form = useForm<VehicleFormInput, unknown, VehicleFormValues>({
    resolver: zodResolver(vehicleFormSchema),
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
  return (
    <div>
      <AppHeader title={id ? "Edit vehicle" : "Add vehicle"} back={id ? "/vehicles" : true} />
      <Page className="pt-3">
        <form id="vehicle-form" onSubmit={submit} className="space-y-5" noValidate>
          <Car3D vehicle={preview} className="aspect-[16/9] w-full" />
          <Field label="Vehicle type" error={errors.type?.message}>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5" role="radiogroup" aria-label="Vehicle type">
              {VEHICLE_TYPES.map((t) => (
                <button key={t} type="button" role="radio" aria-checked={type === t} onClick={() => form.setValue("type", t, { shouldDirty: true })}
                  className={cn("flex flex-col items-center gap-1 rounded-xl border p-3 text-sm font-medium transition-colors", type === t ? "border-primary bg-accent-soft text-accent-text" : "border-border bg-card hover:bg-muted")}>
                  <CarThumb vehicle={{ type: t, make: null, model: null, colour: colour || null }} className="h-9 w-16" />{VEHICLE_LABEL[t]}
                </button>
              ))}
            </div>
          </Field>
          {id ? (
            // Saved plates are only ever shown masked; changing one means adding the vehicle again.
            <Field label="Number plate" htmlFor="plate" hint="To change the plate, remove this vehicle and add it again.">
              <Input id="plate" value={plate ? maskPlate(plate) : ""} readOnly disabled className="font-mono tracking-wider" />
            </Field>
          ) : (
            <Field label="Number plate" htmlFor="plate" error={errors.registration_number?.message} hint={hint ?? "As printed, e.g. KA 05 MN 1234 or 22 BH 1234 AA"}>
              <Input id="plate" autoCapitalize="characters" autoComplete="off" aria-invalid={!!errors.registration_number} className="font-mono uppercase tracking-wider"
                {...form.register("registration_number", { onChange: (e) => form.setValue("registration_number", formatPlateInput(e.target.value)) })} />
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Make" htmlFor="make"><Input id="make" list="makes" placeholder={two ? "Honda" : "Maruti Suzuki"} {...form.register("make")} /></Field>
            <Field label="Model" htmlFor="model"><Input id="model" list="models" placeholder={two ? "Activa" : "Swift"} {...form.register("model")} /></Field>
            <datalist id="makes">{makesFor(two).map((m) => <option key={m} value={m} />)}</datalist>
            <datalist id="models">{modelsFor(make, two).map((m) => <option key={m.model} value={m.model} />)}</datalist>
            <Field label="Colour" htmlFor="colour"><Select id="colour" {...form.register("colour")}><option value="">Choose</option>{COLOURS.map((c) => <option key={c}>{c}</option>)}</Select></Field>
            <Field label="Fuel" htmlFor="fuel"><Select id="fuel" {...form.register("fuel")}><option value="">Choose</option>{Object.entries(FUEL_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          </div>
          <label className="flex items-center gap-3 text-sm"><input type="checkbox" className="size-5 accent-[var(--primary)]" {...form.register("is_default")} />Use as my default vehicle</label>
        </form>
      </Page>
      <StickyBar><Button form="vehicle-form" type="submit" block size="lg" loading={form.formState.isSubmitting}>{id ? "Save changes" : "Add vehicle"}</Button></StickyBar>
    </div>
  );
}
