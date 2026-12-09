"use client";
import { formatDuration } from "@/lib/pricing";
import { cn, formatIST } from "@/lib/utils";

const DURATIONS = [60, 120, 180, 240, 480, 1440];
const IST = "+05:30";

/** Date (YYYY-MM-DD) and time (HH:MM) in Bengaluru for an instant. */
export function istParts(d: Date) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
export const fromIST = (date: string, time: string) => new Date(`${date}T${time}:00${IST}`);

function presets(now: Date) {
  const today = istParts(now).date;
  const tomorrow = istParts(new Date(now.getTime() + 86_400_000)).date;
  const nextHalf = new Date(Math.ceil(now.getTime() / 1_800_000) * 1_800_000);
  const out = [{ label: "Now", start: nextHalf }];
  const tonight = fromIST(today, "19:00");
  if (tonight > now) out.push({ label: "Tonight 7 PM", start: tonight });
  out.push({ label: "Tomorrow 9 AM", start: fromIST(tomorrow, "09:00") });
  return out;
}

export function WhenPicker({ start, minutes, onChange }: { start: Date; minutes: number; onChange: (start: Date, minutes: number) => void }) {
  const now = new Date();
  const { date, time } = istParts(start);
  const end = new Date(start.getTime() + minutes * 60_000);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {presets(now).map((p) => {
          const on = Math.abs(p.start.getTime() - start.getTime()) < 60_000;
          return (
            <button key={p.label} type="button" aria-pressed={on} onClick={() => onChange(p.start, minutes)}
              className={cn("rounded-full border-2 px-3 py-1.5 text-sm font-semibold transition-all active:scale-95", on ? "border-foreground bg-primary text-primary-foreground" : "border-foreground/20 hover:border-foreground")}>
              {p.label}
            </button>
          );
        })}
        <label className="flex items-center gap-1 rounded-full border-2 border-foreground/20 px-2 py-0.5 text-sm">
          <span className="sr-only">Date</span>
          <input type="date" value={date} min={istParts(now).date} onChange={(e) => e.target.value && onChange(fromIST(e.target.value, time), minutes)} className="bg-transparent py-1 outline-none" />
        </label>
        <label className="flex items-center gap-1 rounded-full border-2 border-foreground/20 px-2 py-0.5 text-sm">
          <span className="sr-only">Arrival time</span>
          <input type="time" step={1800} value={time} onChange={(e) => e.target.value && onChange(fromIST(date, e.target.value), minutes)} className="bg-transparent py-1 outline-none" />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="How long">
        <span className="font-mono text-[11px] text-muted-foreground">FOR</span>
        {DURATIONS.map((m) => (
          <button key={m} type="button" aria-pressed={m === minutes} onClick={() => onChange(start, m)}
            className={cn("rounded-full px-3 py-1 font-mono text-xs font-bold transition-all active:scale-95", m === minutes ? "bg-pop text-ink" : "bg-muted hover:bg-foreground/10")}>
            {m === 1440 ? "1 day" : `${m / 60} h`}
          </button>
        ))}
        <span className="ml-auto font-mono text-[11px] text-muted-foreground">
          {formatIST(start, { weekday: "short", hour: "numeric", minute: "2-digit" })} → {formatIST(end, { hour: "numeric", minute: "2-digit" })} · {formatDuration(minutes)}
        </span>
      </div>
    </div>
  );
}
