"use client";
import { useState } from "react";
import { Camera, Lightbulb, Lock, ShieldCheck, Umbrella, Zap, DoorOpen } from "lucide-react";
import { FACILITIES } from "@shared/lib/listing";
import { cn } from "@/lib/utils";
import { StepFooter } from "../step-footer";
import { useSaveStep } from "../use-save";
import type { WizardContext } from "../wizard";

type Key = keyof typeof FACILITIES;
const ICONS: Record<Key, React.ComponentType<{ className?: string }>> = {
  cctv: Camera, security_guard: ShieldCheck, lighting: Lightbulb, ev_charging: Zap,
  weather_protection: Umbrella, independent_access: DoorOpen, gated: Lock,
};

export function FacilitiesStep({ bundle, onMissing }: WizardContext) {
  const { save, saving } = useSaveStep(bundle.property.id, onMissing);
  const [on, setOn] = useState<Record<Key, boolean>>(() =>
    Object.fromEntries(Object.keys(FACILITIES).map((k) => [k, Boolean(bundle.facilities?.[k])])) as Record<Key, boolean>,
  );
  return (
    <form onSubmit={async (e) => { e.preventDefault(); await save({ step: "facilities", data: on }, 5); }} className="space-y-5">
      <p className="text-sm text-muted-foreground">Tick only what drivers will actually find. Anything listed here can be raised in a dispute if it's missing.</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {(Object.keys(FACILITIES) as Key[]).map((k) => {
          const Icon = ICONS[k];
          return (
            <button key={k} type="button" aria-pressed={on[k]} onClick={() => setOn((s) => ({ ...s, [k]: !s[k] }))}
              className={cn("pf-lift flex flex-col items-start gap-3 rounded-[22px] border-2 p-4 text-left transition-colors",
                on[k] ? "border-foreground bg-primary text-primary-foreground" : "border-foreground/15 bg-card")}>
              <Icon className={cn("size-6", on[k] ? "text-pop" : "text-muted-foreground")} />
              <span className="font-semibold">{FACILITIES[k]}</span>
            </button>
          );
        })}
      </div>
      <StepFooter step={4} saving={saving} />
    </form>
  );
}
