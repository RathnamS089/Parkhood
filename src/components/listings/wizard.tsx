"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { Check } from "lucide-react";
import { Badge, Notice } from "@/components/ui/misc";
import { MISSING_LABELS, STATUS_LABEL, WIZARD_STEPS } from "@/lib/listing";
import type { ListingBundle } from "@/lib/listing-data";
import type { LotPrefill } from "@/lib/lot-prefill";
import { cn } from "@/lib/utils";
import { LocationStep } from "./steps/location-step";
import { SpacesStep } from "./steps/spaces-step";
import { PhotosStep } from "./steps/photos-step";
import { FacilitiesStep } from "./steps/facilities-step";
import { AvailabilityStep } from "./steps/availability-step";
import { PricingStep } from "./steps/pricing-step";
import { AccessStep } from "./steps/access-step";
import { DeclarationsStep } from "./steps/declarations-step";
import { PreviewStep } from "./steps/preview-step";

export interface WizardContext {
  bundle: ListingBundle;
  userId: string;
  commissionBps: number;
  mapsKey?: string;
  supabaseUrl?: string;
  /** A real lot picked in the driver app to start this listing from. */
  lotPrefill?: LotPrefill | null;
  onMissing: (m: string[]) => void;
  missing: string[];
}


/** Which steps are "done" according to the server's readiness codes. */
function stepDone(n: number, missing: string[], b: ListingBundle) {
  const blockers = Object.entries(MISSING_LABELS).filter(([, v]) => v.step === n).map(([k]) => k);
  if (n === 4) return Boolean(b.facilities);
  if (blockers.length === 0) return false;
  return blockers.every((k) => !missing.includes(k));
}

export function ListingWizard(props: Omit<WizardContext, "onMissing" | "missing"> & { step: number }) {
  const [missing, setMissing] = useState(props.bundle.missing);
  const ctx: WizardContext = { ...props, missing, onMissing: setMissing };
  const step = Math.min(9, Math.max(1, props.step));
  const meta = WIZARD_STEPS[step - 1];
  const status = STATUS_LABEL[props.bundle.property.status] ?? STATUS_LABEL.draft;
  const p = props.bundle.property;
  const railRef = useRef<HTMLOListElement>(null);
  // Keep the current step visible in the horizontal rail on phones.
  useEffect(() => {
    const el = railRef.current?.querySelector<HTMLElement>('[aria-current="step"]');
    const rail = railRef.current;
    if (el && rail && rail.scrollWidth > rail.clientWidth) rail.scrollTo({ left: el.offsetLeft - rail.clientWidth / 2 + el.clientWidth / 2, behavior: "smooth" });
  }, [step]);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[220px_minmax(0,1fr)]">
      <nav aria-label="Listing steps" className="min-w-0 lg:sticky lg:top-24 lg:self-start">
        <ol ref={railRef} className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-2 [scrollbar-width:none] lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
          {WIZARD_STEPS.map((s) => {
            const active = s.n === step;
            const done = stepDone(s.n, missing, props.bundle);
            return (
              <li key={s.n} className="shrink-0">
                <Link
                  href={`?step=${s.n}`}
                  aria-current={active ? "step" : undefined}
                  className={cn(
                    "relative flex items-center gap-3 rounded-full px-3 py-2 text-sm transition-colors",
                    active ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {active && <motion.span layoutId="wizard-step" className="absolute inset-0 rounded-full bg-primary" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
                  <span className={cn(
                    "relative grid size-6 place-items-center rounded-full font-mono text-[11px] font-bold",
                    done ? "bg-pop text-ink" : active ? "bg-primary-foreground/15" : "bg-muted",
                  )}>
                    {done ? <Check className="size-3.5" aria-label="done" /> : s.n}
                  </span>
                  <span className="relative font-semibold">{s.title}</span>
                </Link>
              </li>
            );
          })}
        </ol>
      </nav>

      <section aria-labelledby="step-title" className="min-w-0">
        <div className="mb-6 flex flex-wrap items-center gap-2">
          <Badge tone={status.tone}>{status.label}</Badge>
          {p.is_demo && <Badge tone="demo">Demo listing</Badge>}
          <span className="font-mono text-xs text-muted-foreground">Step {step} of 9</span>
        </div>
        {p.status === "rejected" && p.rejection_reason && (
          <div className="mb-6"><Notice tone="danger" title="Our team asked for changes">{p.rejection_reason}</Notice></div>
        )}
        {p.status === "pending_verification" && (
          <div className="mb-6"><Notice title="Waiting for verification">We usually check listings within a day. You can still edit details while you wait.</Notice></div>
        )}
        <h2 id="step-title" className="font-display text-4xl font-black leading-none sm:text-5xl">{meta.title}</h2>
        <p className="mt-2 mb-6 text-muted-foreground">{meta.blurb}</p>
        <motion.div key={step} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}>
          {step === 1 && <LocationStep {...ctx} />}
          {step === 2 && <SpacesStep {...ctx} />}
          {step === 3 && <PhotosStep {...ctx} />}
          {step === 4 && <FacilitiesStep {...ctx} />}
          {step === 5 && <AvailabilityStep {...ctx} />}
          {step === 6 && <PricingStep {...ctx} />}
          {step === 7 && <AccessStep {...ctx} />}
          {step === 8 && <DeclarationsStep {...ctx} />}
          {step === 9 && <PreviewStep {...ctx} />}
        </motion.div>
      </section>
    </div>
  );
}
