"use client";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { spacesSchema } from "@shared/lib/listing";
import { VEHICLE_CLASS_LABELS, type VehicleClass } from "@shared/types/db";
import { cn } from "@/lib/utils";
import { StepFooter } from "../step-footer";
import { useSaveStep, zodErrors } from "../use-save";
import type { WizardContext } from "../wizard";

interface SpaceDraft {
  key: string;
  id?: string;
  label: string;
  length_cm: string;
  width_cm: string;
  max_height_cm: string;
  entrance_width_cm: string;
  turning_clearance_cm: string;
  supported_classes: VehicleClass[];
  covered: boolean;
  is_active: boolean;
}

// Rough minimum bay sizes (cm) used only to warn, never to certify.
const TYPICAL: Record<VehicleClass, { l: number; w: number }> = {
  two_wheeler: { l: 200, w: 90 }, hatchback: { l: 400, w: 220 }, sedan: { l: 470, w: 230 }, suv: { l: 490, w: 240 }, muv: { l: 500, w: 240 },
};

const str = (v: unknown) => (v == null ? "" : String(v));
let seq = 0;
const blank = (n: number): SpaceDraft => ({
  key: `new-${seq++}`, label: `Space ${n}`, length_cm: "", width_cm: "", max_height_cm: "", entrance_width_cm: "",
  turning_clearance_cm: "", supported_classes: ["hatchback", "sedan"], covered: false, is_active: true,
});

export function SpacesStep({ bundle, onMissing }: WizardContext) {
  const { save, saving, errors, setErrors } = useSaveStep(bundle.property.id, onMissing);
  const [spaces, setSpaces] = useState<SpaceDraft[]>(() =>
    bundle.spaces.length
      ? bundle.spaces.map((s) => ({
          key: s.id, id: s.id, label: s.label, length_cm: str(s.length_cm), width_cm: str(s.width_cm),
          max_height_cm: str(s.max_height_cm), entrance_width_cm: str(s.entrance_width_cm),
          turning_clearance_cm: str(s.turning_clearance_cm), supported_classes: s.supported_classes, covered: s.covered, is_active: s.is_active,
        }))
      : [blank(1)],
  );
  const set = (i: number, patch: Partial<SpaceDraft>) => setSpaces((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const data = { spaces: spaces.map((s) => Object.fromEntries(Object.entries(s).filter(([k]) => k !== "key"))) };
    const parsed = spacesSchema.safeParse(data);
    if (!parsed.success) return setErrors(zodErrors(parsed.error.issues));
    await save({ step: "spaces", data: parsed.data }, 3);
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <p className="text-sm text-muted-foreground">Measure with a tape if you can. Drivers see these as host-reported sizes, and we use them to hide your space from vehicles that won't fit.</p>
      <AnimatePresence initial={false}>
        {spaces.map((s, i) => {
          const e = (k: string) => errors[`spaces.${i}.${k}`];
          const L = Number(s.length_cm), W = Number(s.width_cm);
          const tight = L && W ? s.supported_classes.filter((c) => L < TYPICAL[c].l || W < TYPICAL[c].w) : [];
          return (
            <motion.div key={s.key} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: -20 }}>
              <Card className="space-y-4 p-5">
                <div className="flex items-end gap-3">
                  <div className="flex-1">
                    <Field label="Name" htmlFor={`label-${i}`} error={e("label")}>
                      <Input id={`label-${i}`} value={s.label} onChange={(ev) => set(i, { label: ev.target.value })} />
                    </Field>
                  </div>
                  {spaces.length > 1 && (
                    <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${s.label}`} onClick={() => setSpaces((x) => x.filter((_, j) => j !== i))}><Trash2 /></Button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {([
                    ["length_cm", "Length (cm)", true], ["width_cm", "Width (cm)", true], ["max_height_cm", "Height limit (cm)", false],
                    ["entrance_width_cm", "Gate width (cm)", false], ["turning_clearance_cm", "Turning room (cm)", false],
                  ] as const).map(([k, label, req]) => (
                    <Field key={k} label={req ? label : `${label}, optional`} htmlFor={`${k}-${i}`} error={e(k)}>
                      <Input id={`${k}-${i}`} inputMode="numeric" value={s[k]} onChange={(ev) => set(i, { [k]: ev.target.value.replace(/\D/g, "") })} aria-invalid={!!e(k)} />
                    </Field>
                  ))}
                </div>
                <fieldset>
                  <legend className="mb-2 text-sm font-semibold">Fits</legend>
                  <div className="flex flex-wrap gap-2">
                    {(Object.keys(VEHICLE_CLASS_LABELS) as VehicleClass[]).map((c) => {
                      const on = s.supported_classes.includes(c);
                      return (
                        <button key={c} type="button" aria-pressed={on}
                          onClick={() => set(i, { supported_classes: on ? s.supported_classes.filter((x) => x !== c) : [...s.supported_classes, c] })}
                          className={cn("rounded-full border-2 px-3 py-1.5 text-sm font-semibold transition-all active:scale-95", on ? "border-foreground bg-primary text-primary-foreground" : "border-foreground/20 hover:border-foreground")}>
                          {VEHICLE_CLASS_LABELS[c]}
                        </button>
                      );
                    })}
                  </div>
                  {e("supported_classes") && <p role="alert" className="mt-1 text-xs text-destructive">{e("supported_classes")}</p>}
                  {tight.length > 0 && (
                    <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                      {L} × {W} cm is smaller than a typical {tight.map((c) => VEHICLE_CLASS_LABELS[c]).join(", ")} bay. Double-check before ticking it.
                    </p>
                  )}
                </fieldset>
                <div className="flex flex-wrap gap-6">
                  <label className="flex items-center gap-3 text-sm font-medium"><Switch checked={s.covered} onCheckedChange={(v) => set(i, { covered: v })} /> Covered</label>
                  <label className="flex items-center gap-3 text-sm font-medium"><Switch checked={s.is_active} onCheckedChange={(v) => set(i, { is_active: v })} /> Available to book</label>
                </div>
              </Card>
            </motion.div>
          );
        })}
      </AnimatePresence>
      {errors.spaces && <p role="alert" className="text-sm text-destructive">{errors.spaces}</p>}
      {spaces.length < 20 && (
        <Button type="button" variant="outline" onClick={() => setSpaces((s) => [...s, blank(s.length + 1)])}><Plus /> Add another space</Button>
      )}
      <StepFooter step={2} saving={saving} />
    </form>
  );
}
