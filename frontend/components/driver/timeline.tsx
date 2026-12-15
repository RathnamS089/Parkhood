"use client";
import { useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { fmtTime, istParts } from "@shared/driver/lib/time";
import { viewState, type Selection, type SlotView } from "@/driver/lib/slots";
import type { Slot } from "@shared/driver/types";
import { cn } from "@/lib/utils";

const COLOR: Record<SlotView, string> = {
  available: "bg-[var(--slot-available)] shadow-[inset_0_0_0_1px_var(--slot-available-edge)] hover:brightness-95",
  unavailable: "bg-[var(--slot-unavailable)] bg-[repeating-linear-gradient(135deg,transparent_0_4px,rgb(0_0_0/0.06)_4px_6px)] cursor-not-allowed",
  booked: "bg-[var(--slot-booked)] cursor-not-allowed",
  held: "bg-[var(--slot-held)] cursor-not-allowed",
  selected: "bg-[var(--slot-selected)]",
};
const LABEL: Record<SlotView, string> = { available: "Available", unavailable: "Unavailable", booked: "Already booked", held: "On hold, someone is booking", selected: "Selected" };
const LEGEND: Partial<Record<SlotView, string>> = { held: "On hold" };

/** With `slots`, lists only the states that appear in them; `live` adds "On hold" (the rush line). */
export function TimelineLegend({ className, slots, live }: { className?: string; slots?: Slot[]; live?: boolean }) {
  const all: SlotView[] = live ? ["available", "selected", "held", "booked", "unavailable"] : ["available", "selected", "booked", "unavailable"];
  const keys = all.filter((k) => !slots || slots.some((s) => s.state === k));
  return (
    <ul className={cn("flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground", className)} aria-label="Legend">
      {keys.map((k) => (
        <li key={k} className="inline-flex items-center gap-1.5"><span className={cn("size-3 rounded-sm", COLOR[k])} />{LEGEND[k] ?? LABEL[k]}</li>
      ))}
    </ul>
  );
}

/**
 * Horizontal availability timeline from the wireframe: one cell per slot.
 * Tap a start slot, then an end slot; the range must be continuous and free.
 */
export function Timeline({ slots, selection, onTap, compact, scrollToIndex }: {
  slots: Slot[]; selection: Selection | null; onTap?: (i: number) => void; compact?: boolean; scrollToIndex?: number;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const cell = compact ? 14 : 30;
  useEffect(() => {
    if (scrollToIndex == null || !scroller.current) return;
    scroller.current.scrollTo({ left: Math.max(0, scrollToIndex * (cell + 2) - 24), behavior: "smooth" });
  }, [scrollToIndex, cell]);
  return (
    <div ref={scroller} className="no-scrollbar overflow-x-auto pb-1">
      <div className="inline-flex flex-col gap-1.5 px-0.5">
        <div className="flex gap-0.5" role={onTap ? "group" : "img"} aria-label={onTap ? "Availability timeline, tap a start and an end" : "Availability today"}>
          {slots.map((s, i) => {
            const v = viewState(slots, selection, i);
            const edge = selection && (i === selection.start || i === selection.end);
            return onTap ? (
              <motion.button
                key={s.starts_at}
                type="button"
                whileTap={{ scale: 0.9 }}
                onClick={() => onTap(i)}
                aria-pressed={v === "selected"}
                aria-label={`${fmtTime(s.starts_at)} to ${fmtTime(s.ends_at)}, ${LABEL[v]}`}
                data-state={v}
                className={cn("h-14 shrink-0 rounded-md transition-colors", COLOR[v], v === "held" && "pf-held", edge && "ring-2 ring-[var(--slot-selected)] ring-offset-2 ring-offset-card")}
                style={{ width: cell }}
              />
            ) : (
              <span key={s.starts_at} data-state={v} className={cn("h-6 shrink-0 rounded-[3px] transition-colors duration-300", COLOR[v], v === "held" && "pf-held")} style={{ width: cell }} />
            );
          })}
        </div>
        <div className="flex gap-0.5 text-[12px] tabular-nums text-muted-foreground" aria-hidden>
          {slots.map((s) => {
            const { minutesOfDay } = istParts(s.starts_at);
            const every = compact ? 360 : 120;
            return <span key={s.starts_at} className="shrink-0 whitespace-nowrap" style={{ width: cell }}>{minutesOfDay % every === 0 ? fmtTime(s.starts_at).replace(":00", "") : ""}</span>;
          })}
        </div>
      </div>
    </div>
  );
}

const ROW = 30; // px per 30-minute slot

/**
 * Google Calendar–style day view of the same slots: hours down the side,
 * booked time as blocks, your selection as an event. Tap a start and an end,
 * exactly like the horizontal timeline.
 */
export function DayCalendar({ slots, selection, onTap, eventTitle, eventDetail }: {
  slots: Slot[]; selection: Selection | null; onTap: (i: number) => void; eventTitle?: string; eventDetail?: string;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const first = Math.max(0, slots.findIndex((s) => s.state !== "unavailable"));
  const focus = selection?.start ?? first;
  useEffect(() => {
    scroller.current?.scrollTo({ top: Math.max(0, focus * ROW - ROW * 2), behavior: "smooth" });
  }, [focus]);
  // Runs of booked (and live held) slots, drawn as one block each.
  const runs: { start: number; end: number; held: boolean }[] = [];
  slots.forEach((s, i) => {
    if (s.state !== "booked" && s.state !== "held") return;
    const held = s.state === "held";
    const last = runs.at(-1);
    if (last && last.end === i - 1 && last.held === held) last.end = i; else runs.push({ start: i, end: i, held });
  });
  return (
    <div ref={scroller} className="relative h-[26rem] overflow-y-auto rounded-xl border border-border bg-card" role="group" aria-label="Day calendar, tap a start and an end">
      <div className="relative" style={{ height: slots.length * ROW }}>
        {slots.map((s, i) => {
          const v = viewState(slots, selection, i);
          const onHour = istParts(s.starts_at).minutesOfDay % 60 === 0;
          return (
            <div key={s.starts_at} className={cn("absolute inset-x-0 flex", onHour ? "border-t border-border" : "border-t border-dashed border-border/50")} style={{ top: i * ROW, height: ROW }}>
              <span className="w-16 shrink-0 -translate-y-2 pr-2 text-right text-[11px] text-muted-foreground">{onHour ? fmtTime(s.starts_at) : ""}</span>
              <button
                type="button"
                onClick={() => onTap(i)}
                data-state={v}
                aria-pressed={v === "selected"}
                aria-label={`${fmtTime(s.starts_at)} to ${fmtTime(s.ends_at)}, ${LABEL[v]}`}
                className={cn("mr-2 flex-1 transition-colors", v === "available" ? "hover:bg-[var(--slot-available)]" : v === "unavailable" ? "cursor-not-allowed bg-[repeating-linear-gradient(135deg,transparent_0_4px,rgb(0_0_0/0.05)_4px_6px)]" : "")}
              />
            </div>
          );
        })}
        {runs.map((r) => (
          <div key={`${r.start}-${r.held}`} aria-hidden className={cn("pointer-events-none absolute left-16 right-2 rounded-md border px-2 py-1 text-xs font-medium", r.held ? "pf-held border-[var(--slot-held)] bg-[color-mix(in_oklab,var(--slot-held)_45%,transparent)]" : "border-[var(--slot-booked)] bg-[color-mix(in_oklab,var(--slot-booked)_30%,transparent)]")} style={{ top: r.start * ROW + 1, height: (r.end - r.start + 1) * ROW - 2 }}>
            {r.held ? "On hold" : "Booked"} · {fmtTime(slots[r.start].starts_at)}–{fmtTime(slots[r.end].ends_at)}
          </div>
        ))}
        {selection && (
          <motion.div layout aria-hidden className="pointer-events-none absolute left-16 right-2 rounded-md bg-[var(--slot-selected)] px-2 py-1 text-xs text-white shadow-md" style={{ top: selection.start * ROW + 1, height: (selection.end - selection.start + 1) * ROW - 2 }}>
            <p className="font-semibold">{eventTitle ?? "Your parking"}</p>
            <p className="opacity-90">{fmtTime(slots[selection.start].starts_at)} – {fmtTime(slots[selection.end].ends_at)}{eventDetail ? ` · ${eventDetail}` : ""}</p>
          </motion.div>
        )}
      </div>
    </div>
  );
}
