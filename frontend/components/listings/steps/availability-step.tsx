"use client";
import { useState } from "react";
import { motion } from "framer-motion";
import { Field, Input, Select } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { WEEKDAYS, availabilitySchema, hm } from "@shared/lib/listing";
import { cn } from "@/lib/utils";
import { StepFooter } from "../step-footer";
import { useSaveStep, zodErrors } from "../use-save";
import type { WizardContext } from "../wizard";

interface Day { on: boolean; start: string; end: string }
const PRESETS: { label: string; days: number[]; start: string; end: string }[] = [
  { label: "Office hours (Mon–Fri, 9 to 6)", days: [1, 2, 3, 4, 5], start: "09:00", end: "18:00" },
  { label: "Nights (every day, 8 pm to 8 am)", days: [0, 1, 2, 3, 4, 5, 6], start: "20:00", end: "08:00" },
  { label: "Weekends, all day", days: [0, 6], start: "00:00", end: "24:00" },
  { label: "Always (24/7)", days: [0, 1, 2, 3, 4, 5, 6], start: "00:00", end: "24:00" },
];
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** A 24-hour strip showing the open part of the day (wraps for overnight windows). */
function DayBar({ d }: { d: Day }) {
  if (!d.on) return <div className="h-3 rounded-full bg-muted" />;
  const s = mins(d.start), e = d.end === "24:00" ? 1440 : mins(d.end);
  const segs = e > s ? [[s, e]] : [[s, 1440], [0, e]];
  return (
    <div className="relative h-3 overflow-hidden rounded-full bg-muted">
      {segs.map(([a, b], i) => (
        <motion.span key={i} layout className="absolute inset-y-0 rounded-full bg-pop" style={{ left: `${(a / 1440) * 100}%`, width: `${((b - a) / 1440) * 100}%` }} transition={{ type: "spring", stiffness: 300, damping: 30 }} />
      ))}
    </div>
  );
}

export function AvailabilityStep({ bundle, onMissing }: WizardContext) {
  const p = bundle.property;
  const { save, saving, errors, setErrors } = useSaveStep(p.id, onMissing);
  const multi = new Set(bundle.schedule.map((w) => w.weekday)).size < bundle.schedule.length;
  const [days, setDays] = useState<Day[]>(() =>
    WEEKDAYS.map((_, wd) => {
      const w = bundle.schedule.find((x) => x.weekday === wd);
      return w ? { on: true, start: hm(w.start_time), end: w.end_time.startsWith("24") ? "24:00" : hm(w.end_time) } : { on: false, start: "09:00", end: "18:00" };
    }),
  );
  const set = (i: number, patch: Partial<Day>) => setDays((d) => d.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const data = {
      windows: days.flatMap((d, weekday) => (d.on ? [{ weekday, start_time: d.start, end_time: d.end }] : [])),
      buffer_minutes: f.get("buffer_minutes"), min_notice_minutes: f.get("min_notice_minutes"), advance_booking_days: f.get("advance_booking_days"),
    };
    const parsed = availabilitySchema.safeParse(data);
    if (!parsed.success) return setErrors(zodErrors(parsed.error.issues));
    await save({ step: "availability", data: parsed.data }, 6);
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {PRESETS.map((pr) => (
          <button key={pr.label} type="button" className="rounded-full border-2 border-foreground/20 px-3 py-1.5 text-sm font-semibold transition-all hover:border-foreground active:scale-95"
            onClick={() => setDays(WEEKDAYS.map((_, wd) => ({ on: pr.days.includes(wd), start: pr.start, end: pr.end })))}>
            {pr.label}
          </button>
        ))}
      </div>
      {multi && <p className="text-xs text-amber-700 dark:text-amber-300">Some days had more than one window. This editor keeps one window per day.</p>}
      <ul className="space-y-2">
        {days.map((d, i) => {
          const allDay = d.start === "00:00" && d.end === "24:00";
          return (
            <li key={i} className={cn("grid grid-cols-[3.5rem_auto_1fr] items-center gap-3 rounded-2xl p-3 transition-colors sm:grid-cols-[3.5rem_auto_auto_1fr]", d.on ? "bg-card" : "bg-transparent")}>
              <span className="font-display text-2xl font-black">{WEEKDAYS[i]}</span>
              <Switch checked={d.on} onCheckedChange={(v) => set(i, { on: v })} aria-label={`Open on ${WEEKDAYS[i]}`} />
              <div className={cn("col-span-3 flex flex-wrap items-center gap-2 text-sm sm:col-span-1", !d.on && "opacity-40")}>
                <label className="flex items-center gap-1.5"><input type="checkbox" checked={allDay} disabled={!d.on} onChange={(e) => set(i, e.target.checked ? { start: "00:00", end: "24:00" } : { start: "09:00", end: "18:00" })} /> All day</label>
                {!allDay && (
                  <>
                    <Input type="time" aria-label={`${WEEKDAYS[i]} from`} value={d.start} disabled={!d.on} onChange={(e) => set(i, { start: e.target.value })} className="h-9 w-28" />
                    <span>to</span>
                    <Input type="time" aria-label={`${WEEKDAYS[i]} until`} value={d.end === "24:00" ? "23:59" : d.end} disabled={!d.on} onChange={(e) => set(i, { end: e.target.value })} className="h-9 w-28" />
                    {d.on && mins(d.end) <= mins(d.start) && d.end !== "24:00" && <span className="font-mono text-[11px] text-muted-foreground">ends next day</span>}
                  </>
                )}
              </div>
              <div className="col-span-3 sm:col-span-1"><DayBar d={d} /></div>
            </li>
          );
        })}
      </ul>
      {errors.windows && <p role="alert" className="text-sm text-destructive">{errors.windows}</p>}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Gap between bookings" htmlFor="buffer_minutes" hint="Time to clear the space between drivers">
          <Select id="buffer_minutes" name="buffer_minutes" defaultValue={String(p.buffer_minutes)}>
            {[0, 10, 15, 30, 45, 60].map((m) => <option key={m} value={m}>{m ? `${m} min` : "None"}</option>)}
          </Select>
        </Field>
        <Field label="Minimum notice" htmlFor="min_notice_minutes">
          <Select id="min_notice_minutes" name="min_notice_minutes" defaultValue={String(p.min_notice_minutes)}>
            {[[0, "None"], [15, "15 min"], [30, "30 min"], [60, "1 hour"], [180, "3 hours"], [720, "12 hours"], [1440, "1 day"]].map(([m, l]) => <option key={m} value={m}>{l}</option>)}
          </Select>
        </Field>
        <Field label="Book up to" htmlFor="advance_booking_days">
          <Select id="advance_booking_days" name="advance_booking_days" defaultValue={String(p.advance_booking_days)}>
            {[7, 14, 30, 60, 90, 180].map((d) => <option key={d} value={d}>{d} days ahead</option>)}
          </Select>
        </Field>
      </div>
      <p className="text-sm text-muted-foreground">Block off one-off dates later from the calendar. Times are Bengaluru time.</p>
      <StepFooter step={5} saving={saving} />
    </form>
  );
}
