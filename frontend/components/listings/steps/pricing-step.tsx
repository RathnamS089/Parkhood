"use client";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Field, Input, Select } from "@/components/ui/input";
import { hostTakeHome, pricingSchema } from "@shared/lib/listing";
import { formatINR } from "@/lib/utils";
import { StepFooter } from "../step-footer";
import { useSaveStep, zodErrors } from "../use-save";
import type { WizardContext } from "../wizard";

const rupees = (paise: unknown) => (paise == null ? "" : String(Number(paise) / 100));
const toPaise = (r: string) => (r.trim() === "" ? null : Math.round(Number(r) * 100));

/** Animated number so the take-home figure ticks as the host types. */
function Ticker({ value }: { value: string }) {
  return (
    <span className="relative inline-block overflow-hidden align-bottom">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={value} initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "-100%" }} transition={{ duration: 0.25 }} className="inline-block">
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

export function PricingStep({ bundle, commissionBps, onMissing }: WizardContext) {
  const pr = bundle.pricing;
  const { save, saving, errors, setErrors } = useSaveStep(bundle.property.id, onMissing);
  const [v, setV] = useState({
    hourly: rupees(pr?.hourly_paise) || "40", daily: rupees(pr?.daily_paise), weekly: rupees(pr?.weekly_paise),
    monthly: rupees(pr?.monthly_paise), weekend: rupees(pr?.weekend_hourly_paise),
  });
  const hourly = toPaise(v.hourly) ?? 0;
  const take = hostTakeHome(hourly, commissionBps);
  const eveningsPerMonth = take.payout * 3 * 22; // 3 h × 22 weekday evenings

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const data = {
      hourly_paise: toPaise(v.hourly), daily_paise: toPaise(v.daily), weekly_paise: toPaise(v.weekly),
      monthly_paise: toPaise(v.monthly), weekend_hourly_paise: toPaise(v.weekend),
      min_duration_minutes: f.get("min_duration_minutes"), max_duration_minutes: f.get("max_duration_minutes"),
      long_stay_discount_bps: f.get("long_stay_discount_bps"),
    };
    const parsed = pricingSchema.safeParse(data);
    if (!parsed.success) {
      const errs = zodErrors(parsed.error.issues);
      return setErrors({ hourly: errs.hourly_paise && "Between ₹5 and ₹1,000 an hour", daily: errs.daily_paise, weekly: errs.weekly_paise, monthly: errs.monthly_paise, weekend: errs.weekend_hourly_paise, max: errs.max_duration_minutes });
    }
    await save({ step: "pricing", data: parsed.data }, 7);
  }

  const money = (k: keyof typeof v, label: string, hint?: string) => (
    <Field label={label} htmlFor={k} error={errors[k]} hint={hint}>
      <div className="relative">
        <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground">₹</span>
        <Input id={k} inputMode="decimal" className="pl-8" value={v[k]} onChange={(e) => setV((s) => ({ ...s, [k]: e.target.value.replace(/[^\d.]/g, "") }))} aria-invalid={!!errors[k]} />
      </div>
    </Field>
  );

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <div className="grid gap-6 md:grid-cols-[1fr_260px]">
        <div className="space-y-4">
          {money("hourly", "Per hour", "Most JP Nagar driveways list between ₹30 and ₹60 an hour.")}
          <div className="grid gap-4 sm:grid-cols-2">
            {money("weekend", "Weekend hourly (optional)")}
            {money("daily", "Per day (optional)")}
            {money("weekly", "Per week (optional)")}
            {money("monthly", "Per month (optional)")}
          </div>
        </div>
        <aside className="pf-ticket h-fit rounded-[22px] bg-thermal p-5 font-mono text-sm text-ink" aria-live="polite">
          <p className="mb-3 text-xs uppercase tracking-wider">Per hour</p>
          <div className="flex justify-between"><span>Driver pays</span><span><Ticker value={formatINR(hourly)} /></span></div>
          <div className="flex justify-between text-ink/60"><span>Commission {commissionBps / 100}%</span><span><Ticker value={`−${formatINR(take.commission)}`} /></span></div>
          <div className="mt-2 flex justify-between border-t border-dashed border-ink/30 pt-2 text-base font-bold"><span>You receive</span><span><Ticker value={formatINR(take.payout)} /></span></div>
          <p className="mt-4 text-xs text-ink/60">3 hours on 22 weekday evenings ≈ <strong className="text-ink">{formatINR(eveningsPerMonth)}</strong> a month. An estimate, not a promise.</p>
        </aside>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Shortest booking" htmlFor="min_duration_minutes">
          <Select id="min_duration_minutes" name="min_duration_minutes" defaultValue={String(pr?.min_duration_minutes ?? 60)}>
            {[[30, "30 min"], [60, "1 hour"], [120, "2 hours"], [240, "4 hours"], [1440, "1 day"]].map(([m, l]) => <option key={m} value={m}>{l}</option>)}
          </Select>
        </Field>
        <Field label="Longest booking" htmlFor="max_duration_minutes" error={errors.max}>
          <Select id="max_duration_minutes" name="max_duration_minutes" defaultValue={String(pr?.max_duration_minutes ?? 43200)}>
            {[[240, "4 hours"], [720, "12 hours"], [1440, "1 day"], [10080, "1 week"], [43200, "30 days"], [132480, "92 days"]].map(([m, l]) => <option key={m} value={m}>{l}</option>)}
          </Select>
        </Field>
        <Field label="Long-stay discount" htmlFor="long_stay_discount_bps" hint="For bookings of a week or more">
          <Select id="long_stay_discount_bps" name="long_stay_discount_bps" defaultValue={String(pr?.long_stay_discount_bps ?? 0)}>
            {[0, 500, 1000, 1500, 2000, 3000].map((b) => <option key={b} value={b}>{b ? `${b / 100}%` : "None"}</option>)}
          </Select>
        </Field>
      </div>
      <StepFooter step={6} saving={saving} />
    </form>
  );
}
