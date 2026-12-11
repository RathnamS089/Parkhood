"use client";
import { useState } from "react";
import { Check } from "lucide-react";
import { motion } from "framer-motion";
import { declarationsSchema } from "@shared/lib/listing";
import { cn } from "@/lib/utils";
import { StepFooter } from "../step-footer";
import { useSaveStep } from "../use-save";
import type { WizardContext } from "../wizard";

const ITEMS = [
  ["declared_owner_or_permitted", "I own this space, or I have written permission from the owner, landlord or society to rent it out."],
  ["declared_accurate", "The address, sizes, photos and facilities I've entered are accurate."],
  ["declared_not_public_land", "This is not a public road, footpath or common area I don't control."],
] as const;

export function DeclarationsStep({ bundle, onMissing }: WizardContext) {
  const p = bundle.property;
  const { save, saving } = useSaveStep(p.id, onMissing);
  const [v, setV] = useState(() => Object.fromEntries(ITEMS.map(([k]) => [k, Boolean(p[k])])) as Record<(typeof ITEMS)[number][0], boolean>);
  return (
    <form onSubmit={async (e) => { e.preventDefault(); await save({ step: "declarations", data: declarationsSchema.parse(v) }, 9); }} className="space-y-4">
      {ITEMS.map(([k, text]) => (
        <button key={k} type="button" role="checkbox" aria-checked={v[k]} onClick={() => setV((s) => ({ ...s, [k]: !s[k] }))}
          className={cn("flex w-full items-start gap-4 rounded-[22px] border-2 p-4 text-left transition-colors", v[k] ? "border-foreground bg-card" : "border-foreground/15")}>
          <span className={cn("mt-0.5 grid size-6 shrink-0 place-items-center rounded-md border-2 border-foreground transition-colors", v[k] && "bg-pop")}>
            {v[k] && <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }}><Check className="size-4 text-ink" /></motion.span>}
          </span>
          <span>{text}</span>
        </button>
      ))}
      <p className="text-sm text-muted-foreground">Our team checks every listing before it goes live. You can attach proof such as a tax receipt, rental agreement or society letter on the next step.</p>
      <StepFooter step={8} saving={saving} />
    </form>
  );
}
