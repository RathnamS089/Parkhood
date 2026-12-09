"use client";
import { useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { fmtTime, istParts } from "@/driver/lib/time";
import { viewState, type Selection, type SlotView } from "@/driver/lib/slots";
import type { Slot } from "@/driver/types";
import { cn } from "@/lib/utils";

const COLOR: Record<SlotView, string> = {
  available: "bg-[var(--slot-available)] hover:brightness-95",
  unavailable: "bg-[var(--slot-unavailable)] bg-[repeating-linear-gradient(135deg,transparent_0_4px,rgb(0_0_0/0.06)_4px_6px)] cursor-not-allowed",
  booked: "bg-[var(--slot-booked)] cursor-not-allowed",
  selected: "bg-[var(--slot-selected)]",
};
const LABEL: Record<SlotView, string> = { available: "Available", unavailable: "Unavailable", booked: "Already booked", selected: "Selected" };

export function TimelineLegend({ className }: { className?: string }) {
  return (
    <ul className={cn("flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground", className)} aria-label="Legend">
      {(["available", "selected", "booked", "unavailable"] as const).map((k) => (
        <li key={k} className="inline-flex items-center gap-1.5"><span className={cn("size-3 rounded-sm", COLOR[k])} />{LABEL[k]}</li>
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
                className={cn("h-14 shrink-0 rounded-md transition-colors", COLOR[v], edge && "ring-2 ring-[var(--slot-selected)] ring-offset-2 ring-offset-card")}
                style={{ width: cell }}
              />
            ) : (
              <span key={s.starts_at} data-state={v} className={cn("h-6 shrink-0 rounded-[3px]", COLOR[v])} style={{ width: cell }} />
            );
          })}
        </div>
        <div className="flex gap-0.5 text-[10px] text-muted-foreground" aria-hidden>
          {slots.map((s, i) => {
            const { minutesOfDay } = istParts(s.starts_at);
            const every = compact ? 360 : 120;
            return <span key={s.starts_at} className="shrink-0" style={{ width: cell }}>{minutesOfDay % every === 0 ? (i === 0 && minutesOfDay === 0 ? "12A" : fmtTime(s.starts_at).replace(":00", "").replace(" ", "")) : ""}</span>;
          })}
        </div>
      </div>
    </div>
  );
}
