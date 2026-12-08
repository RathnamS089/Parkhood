"use client";
import { useRef, useState } from "react";
import { motion, useMotionValueEvent, useScroll, useSpring } from "framer-motion";
import { cn } from "@/lib/utils";

export interface Step {
  time: string;
  title: string;
  body: string;
}

/** "One evening" timeline: a line fills as you scroll and each step lights up when reached. */
export function EveningTimeline({ steps }: { steps: Step[] }) {
  const ref = useRef<HTMLOListElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 80%", "end 55%"] });
  const progress = useSpring(scrollYProgress, { stiffness: 120, damping: 30 });
  const [reached, setReached] = useState(0);
  useMotionValueEvent(scrollYProgress, "change", (v) => setReached(Math.min(steps.length, Math.floor(v * steps.length + 0.35))));

  return (
    <ol ref={ref} className="relative mt-12 grid gap-8 md:grid-cols-4 md:gap-6">
      <div aria-hidden className="absolute left-[7px] top-2 bottom-2 w-[3px] rounded-full bg-paper/15 md:left-0 md:right-0 md:top-[7px] md:bottom-auto md:h-[3px] md:w-auto" />
      <motion.div
        aria-hidden
        className="absolute left-[7px] top-2 w-[3px] origin-top rounded-full bg-pop md:hidden"
        style={{ scaleY: progress, height: "calc(100% - 1rem)" }}
      />
      <motion.div aria-hidden className="absolute left-0 right-0 top-[7px] hidden h-[3px] origin-left rounded-full bg-pop md:block" style={{ scaleX: progress }} />
      {steps.map((s, i) => {
        const on = i < reached;
        return (
          <li key={s.time} className="relative pl-9 md:pl-0 md:pt-9">
            <span
              aria-hidden
              className={cn(
                "absolute left-0 top-1 size-[17px] rounded-full border-[3px] transition-all duration-500 md:top-0",
                on ? "scale-110 border-pop bg-pop" : "border-paper/30 bg-night",
              )}
            />
            <p className={cn("font-mono text-sm transition-colors duration-500", on ? "text-pop" : "text-paper/45")}>{s.time}</p>
            <h3 className={cn("mt-3 font-display text-3xl font-extrabold leading-none transition-opacity duration-500", on ? "opacity-100" : "opacity-45")}>{s.title}</h3>
            <p className={cn("mt-3 text-sm leading-relaxed transition-opacity duration-500", on ? "text-paper/80" : "text-paper/40")}>{s.body}</p>
          </li>
        );
      })}
    </ol>
  );
}
