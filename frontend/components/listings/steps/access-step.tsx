"use client";
import { useState } from "react";
import { Field, Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ACCESS_METHODS, accessSchema } from "@shared/lib/listing";
import { cn } from "@/lib/utils";
import { StepFooter } from "../step-footer";
import { useSaveStep, zodErrors } from "../use-save";
import type { WizardContext } from "../wizard";

const POLICIES = {
  flexible: "Flexible: full refund up to 1 hour before",
  moderate: "Moderate: full refund up to 6 hours before",
  strict: "Strict: 50% refund up to 24 hours before",
} as const;

function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cn("w-full rounded-md border-2 border-input bg-card px-4 py-3 text-base transition-colors focus:border-foreground sm:text-sm aria-[invalid=true]:border-destructive", props.className)} />;
}

export function AccessStep({ bundle, onMissing }: WizardContext) {
  const p = bundle.property;
  const priv = bundle.priv;
  const { save, saving, errors, setErrors } = useSaveStep(p.id, onMissing);
  const [method, setMethod] = useState<keyof typeof ACCESS_METHODS>(p.access_method);
  const [policy, setPolicy] = useState<keyof typeof POLICIES>(p.cancellation_policy);
  const [instant, setInstant] = useState<boolean>(p.instant_book);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const data = {
      access_method: method, instant_book: instant, cancellation_policy: policy,
      entry_instructions: f.get("entry_instructions"), gate_code_hint: f.get("gate_code_hint"),
      emergency_contact_phone: f.get("emergency_contact_phone"), emergency_procedure: f.get("emergency_procedure"),
      house_rules: f.get("house_rules"), restrictions: f.get("restrictions"),
    };
    const parsed = accessSchema.safeParse(data);
    if (!parsed.success) return setErrors(zodErrors(parsed.error.issues));
    await save({ step: "access", data: parsed.data }, 8);
  }

  if (!priv) return <p className="text-muted-foreground">Add the location in step 1 first.</p>;

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-semibold">How do drivers get in?</legend>
        {(Object.keys(ACCESS_METHODS) as (keyof typeof ACCESS_METHODS)[]).map((k) => (
          <label key={k} className={cn("flex cursor-pointer items-center gap-3 rounded-2xl border-2 p-3 text-sm transition-colors", method === k ? "border-foreground bg-card" : "border-foreground/15")}>
            <input type="radio" name="access_method" checked={method === k} onChange={() => setMethod(k)} className="accent-[var(--pop)]" />
            {ACCESS_METHODS[k]}
          </label>
        ))}
      </fieldset>
      <Field label="Entry instructions" htmlFor="entry_instructions" error={errors.entry_instructions} hint="Only shared after payment. E.g. “Green gate, ring the bell, park on the left under the shed.”">
        <TextArea id="entry_instructions" name="entry_instructions" rows={3} defaultValue={priv.entry_instructions ?? ""} aria-invalid={!!errors.entry_instructions} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Gate code hint (optional)" htmlFor="gate_code_hint" hint="Don't put the real code here; we send a one-time code for each booking.">
          <Input id="gate_code_hint" name="gate_code_hint" defaultValue={priv.gate_code_hint ?? ""} />
        </Field>
        <Field label="Emergency contact (optional)" htmlFor="emergency_contact_phone" error={errors.emergency_contact_phone}>
          <Input id="emergency_contact_phone" name="emergency_contact_phone" type="tel" inputMode="tel" defaultValue={priv.emergency_contact_phone ?? ""} />
        </Field>
      </div>
      <Field label="If something goes wrong (optional)" htmlFor="emergency_procedure">
        <TextArea id="emergency_procedure" name="emergency_procedure" rows={2} defaultValue={priv.emergency_procedure ?? ""} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="House rules (optional)" htmlFor="house_rules">
          <TextArea id="house_rules" name="house_rules" rows={3} defaultValue={p.house_rules ?? ""} placeholder="No honking, switch off the engine, don't block the neighbour's gate" />
        </Field>
        <Field label="Restrictions (optional)" htmlFor="restrictions">
          <TextArea id="restrictions" name="restrictions" rows={3} defaultValue={p.restrictions ?? ""} placeholder="No commercial vehicles, no overnight on Sundays" />
        </Field>
      </div>
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-semibold">Cancellation policy</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {(Object.keys(POLICIES) as (keyof typeof POLICIES)[]).map((k) => (
            <button key={k} type="button" aria-pressed={policy === k} onClick={() => setPolicy(k)}
              className={cn("pf-lift rounded-2xl border-2 p-3 text-left text-sm", policy === k ? "border-foreground bg-primary text-primary-foreground" : "border-foreground/15")}>
              {POLICIES[k]}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="flex items-center justify-between gap-4 rounded-2xl bg-card p-4">
        <span><span className="block font-semibold">Instant booking</span><span className="text-sm text-muted-foreground">Drivers book without waiting for you. Off means you approve each request within 6 hours.</span></span>
        <Switch checked={instant} onCheckedChange={setInstant} />
      </label>
      <StepFooter step={7} saving={saving} />
    </form>
  );
}
