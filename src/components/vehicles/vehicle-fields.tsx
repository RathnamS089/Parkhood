"use client";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Bike, Car } from "lucide-react";
import { Field, Input, Select } from "@/components/ui/input";
import { COLOURS, FUEL_LABELS, findModel, makesFor, modelsFor, type Fuel } from "@/content/vehicle-catalog";
import { formatPlateInput, parsePlate, plateHint } from "@/lib/plates";
import { cn } from "@/lib/utils";
import { VEHICLE_CLASS_LABELS, type Vehicle, type VehicleClass } from "@/types/db";

const OTHER = "__other";
const CAR_CLASSES: VehicleClass[] = ["hatchback", "sedan", "suv", "muv"];
const SWATCH: Record<string, string> = {
  White: "#f8f8f4", Silver: "#c9ccd1", Grey: "#6b7280", Black: "#111418", Red: "#c62828", Blue: "#1e4fa3",
  Brown: "#6d4c35", Beige: "#d9c7a3", Green: "#2e7d4f", Yellow: "#f2c94c", Orange: "#e8712c", Maroon: "#6e1a2c",
};

function Chip({ on, onClick, children, className }: { on: boolean; onClick: () => void; children: React.ReactNode; className?: string }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={cn("inline-flex items-center gap-1.5 rounded-full border-2 px-3 py-1.5 text-sm font-semibold transition-all active:scale-95",
        on ? "border-foreground bg-primary text-primary-foreground" : "border-foreground/20 hover:border-foreground", className)}>
      {children}
    </button>
  );
}

/**
 * Vehicle form fields. State is controlled here and mirrored into hidden
 * inputs, so parent forms keep reading values with readVehicle(FormData).
 */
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
  const initialTwo = defaults?.vehicle_class === "two_wheeler";
  const initialKnown = defaults?.make && defaults?.model ? findModel(defaults.make, defaults.model) : undefined;
  const [two, setTwo] = useState(initialTwo);
  const [cls, setCls] = useState<VehicleClass>(defaults?.vehicle_class ?? "hatchback");
  const [make, setMake] = useState(defaults?.make ?? "");
  const [model, setModel] = useState(initialKnown ? initialKnown.model : defaults?.make_model ? OTHER : "");
  const [custom, setCustom] = useState(initialKnown ? "" : defaults?.make_model ?? "");
  const [fuel, setFuel] = useState<Fuel>(defaults?.fuel_type ?? (defaults?.is_ev ? "electric" : "petrol"));
  const [colour, setColour] = useState(defaults?.colour ?? "");
  const [plate, setPlate] = useState(defaults?.registration_number ? formatPlateInput(defaults.registration_number) : "");
  const [plateTouched, setPlateTouched] = useState(false);
  const [dims, setDims] = useState({
    length_cm: String(defaults?.length_cm ?? ""), width_cm: String(defaults?.width_cm ?? ""), height_cm: String(defaults?.height_cm ?? ""),
  });
  const [dimsFromCatalog, setDimsFromCatalog] = useState(false);

  const makes = makesFor(two);
  const models = make && make !== OTHER ? modelsFor(make, two) : [];
  const known = make && model && model !== OTHER ? findModel(make, model) : undefined;
  const makeModel = known ? `${known.make} ${known.model}` : [make !== OTHER ? make : "", custom].filter(Boolean).join(" ").trim();
  const parsed = plate ? parsePlate(plate) : null;
  const hint = plateHint(plate);
  const plateError = errors.registration_number ?? (plateTouched && parsed && !parsed.ok ? parsed.error : undefined);

  function pickType(t: boolean) {
    setTwo(t);
    setCls(t ? "two_wheeler" : "hatchback");
    setMake(""); setModel(""); setCustom("");
  }
  function pickModel(v: string) {
    setModel(v);
    const m = findModel(make, v);
    if (m) {
      setCls(m.cls);
      setFuel(m.fuel);
      setDims({ length_cm: String(m.dims[0]), width_cm: String(m.dims[1]), height_cm: String(m.dims[2]) });
      setDimsFromCatalog(true);
    } else {
      setDimsFromCatalog(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Values read by readVehicle() */}
      <input type="hidden" name={n("vehicle_class")} value={cls} />
      <input type="hidden" name={n("make")} value={make === OTHER ? "" : make} />
      <input type="hidden" name={n("model")} value={known ? known.model : custom} />
      <input type="hidden" name={n("make_model")} value={makeModel} />
      <input type="hidden" name={n("fuel_type")} value={fuel} />
      <input type="hidden" name={n("colour")} value={colour} />

      <div className="flex gap-2" role="group" aria-label="Vehicle type">
        <Chip on={!two} onClick={() => pickType(false)}><Car className="size-4" /> Car</Chip>
        <Chip on={two} onClick={() => pickType(true)}><Bike className="size-4" /> Two-wheeler</Chip>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Make" htmlFor={n("make_select")}>
          <Select id={n("make_select")} value={make} onChange={(e) => { setMake(e.target.value); setModel(e.target.value === OTHER ? OTHER : ""); setDimsFromCatalog(false); }}>
            <option value="" disabled>Choose…</option>
            {makes.map((m) => <option key={m} value={m}>{m}</option>)}
            <option value={OTHER}>Other</option>
          </Select>
        </Field>
        {make && make !== OTHER ? (
          <Field label="Model" htmlFor={n("model_select")} error={!makeModel ? errors.make_model : undefined}>
            <Select id={n("model_select")} value={model} onChange={(e) => pickModel(e.target.value)} aria-invalid={!!errors.make_model && !makeModel}>
              <option value="" disabled>Choose…</option>
              {models.map((m) => <option key={m.model} value={m.model}>{m.model}</option>)}
              <option value={OTHER}>Other</option>
            </Select>
          </Field>
        ) : <div className="hidden sm:block" />}
        {(model === OTHER || make === OTHER) && (
          <Field label={make === OTHER ? "Make and model" : "Model"} htmlFor={n("custom")} error={errors.make_model}>
            <Input id={n("custom")} value={custom} maxLength={60} onChange={(e) => setCustom(e.target.value)} placeholder={two ? "Honda Unicorn" : "Nissan Magnite"} aria-invalid={!!errors.make_model} />
          </Field>
        )}
        {!two && (
          <Field label="Body type" htmlFor={n("cls")} error={errors.vehicle_class} hint={known ? "Set from the model. Change it if yours differs." : undefined}>
            <Select id={n("cls")} value={cls} onChange={(e) => setCls(e.target.value as VehicleClass)}>
              {CAR_CLASSES.map((c) => <option key={c} value={c}>{VEHICLE_CLASS_LABELS[c]}</option>)}
            </Select>
          </Field>
        )}
      </div>

      <Field label="Registration number" htmlFor={n("registration_number")} error={plateError} hint={hint ?? "Bengaluru plates start KA 01–05, 41, 50, 51, 53… Other states and BH series are fine too."}>
        <div className="relative">
          <Input
            id={n("registration_number")} name={n("registration_number")} value={plate} required autoComplete="off" autoCapitalize="characters" spellCheck={false}
            inputMode="text" placeholder="KA 05 MN 1234" maxLength={16}
            onChange={(e) => setPlate(formatPlateInput(e.target.value))} onBlur={() => setPlateTouched(true)}
            aria-invalid={!!plateError}
            className="pl-12 font-mono text-base uppercase tracking-[0.12em]"
          />
          <span aria-hidden className="pointer-events-none absolute left-2 top-1/2 flex h-8 w-8 -translate-y-1/2 flex-col items-center justify-center rounded bg-[#1e4fa3] font-mono text-[9px] font-bold leading-none text-white">
            <span className="size-2 rounded-full border border-white/80" /><span>IND</span>
          </span>
          <AnimatePresence>
            {parsed?.ok && (
              <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-pop px-2 py-0.5 font-mono text-[10px] font-bold text-ink">
                VALID
              </motion.span>
            )}
          </AnimatePresence>
        </div>
      </Field>

      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Fuel</legend>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(FUEL_LABELS) as Fuel[]).filter((f) => !two || f === "petrol" || f === "electric").map((f) => (
            <Chip key={f} on={fuel === f} onClick={() => setFuel(f)}>{FUEL_LABELS[f]}</Chip>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Colour <span className="font-normal text-muted-foreground">(helps hosts spot you)</span></legend>
        <div className="flex flex-wrap gap-2">
          {COLOURS.map((c) => (
            <button key={c} type="button" aria-pressed={colour === c} aria-label={c} title={c} onClick={() => setColour(colour === c ? "" : c)}
              className={cn("size-9 rounded-full border-2 transition-transform active:scale-90", colour === c ? "scale-110 border-foreground ring-2 ring-pop ring-offset-2 ring-offset-background" : "border-foreground/20")}
              style={{ background: SWATCH[c] }} />
          ))}
        </div>
        {colour && <p className="mt-1 text-xs text-muted-foreground">{colour}</p>}
      </fieldset>

      <div>
        <p className="mb-2 text-sm font-semibold">Size <span className="font-normal text-muted-foreground">(helps us hide spaces you won't fit)</span></p>
        <div className="grid grid-cols-3 gap-3">
          {(["length_cm", "width_cm", "height_cm"] as const).map((k) => (
            <Field key={k} label={`${k[0].toUpperCase()}${k.slice(1, k.indexOf("_"))} (cm)`} htmlFor={n(k)} error={errors[k]}>
              <Input id={n(k)} name={n(k)} inputMode="numeric" value={dims[k]} onChange={(e) => { setDims((d) => ({ ...d, [k]: e.target.value.replace(/\D/g, "") })); setDimsFromCatalog(false); }} />
            </Field>
          ))}
        </div>
        {dimsFromCatalog && <p className="mt-1 text-xs text-muted-foreground">Typical size for this model, rounded. Change it if yours has a roof rack, tow bar or other add-ons.</p>}
      </div>
    </div>
  );
}

export function readVehicle(fd: FormData, prefix = "") {
  const g = (k: string) => fd.get(`${prefix}${k}`);
  const s = (k: string) => (g(k) ? String(g(k)) : null);
  const fuel = s("fuel_type");
  return {
    vehicle_class: String(g("vehicle_class") ?? ""),
    registration_number: String(g("registration_number") ?? ""),
    make_model: String(g("make_model") ?? ""),
    make: s("make"),
    model: s("model"),
    fuel_type: fuel as Fuel | null,
    colour: s("colour"),
    length_cm: s("length_cm"),
    width_cm: s("width_cm"),
    height_cm: s("height_cm"),
    is_ev: fuel === "electric",
  };
}
