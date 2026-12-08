"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Car, Home } from "lucide-react";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { AppMode } from "@/types/db";

/** Prominent Driver / Host switch. Users without the host role are sent to host signup. */
export function ModeSwitch({ mode, isHost }: { mode: AppMode; isHost: boolean }) {
  const router = useRouter();
  const [optimistic, setOptimistic] = useState(mode);
  const [pending, start] = useTransition();

  async function switchTo(next: AppMode) {
    if (next === optimistic) return;
    if (next === "host" && !isHost) {
      router.push("/host/start");
      return;
    }
    setOptimistic(next);
    const res = await fetch("/api/me/mode", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode: next }) });
    if (!res.ok) {
      setOptimistic(mode);
      toast.error("Could not switch mode");
      return;
    }
    start(() => {
      router.push(next === "host" ? "/host" : "/explore");
      router.refresh();
    });
  }

  return (
    <div role="radiogroup" aria-label="App mode" className="relative grid grid-cols-2 rounded-full border-2 border-foreground p-1 text-sm" aria-busy={pending}>
      {([
        ["driver", "Driver", Car],
        ["host", "Host", Home],
      ] as const).map(([value, label, Icon]) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={optimistic === value}
          onClick={() => switchTo(value)}
          className={cn(
            "relative inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3 font-semibold transition-colors cursor-pointer active:scale-95",
            optimistic === value ? "text-primary-foreground" : "text-foreground hover:text-accent-text",
          )}
        >
          {optimistic === value && (
            <motion.span layoutId="mode-pill" className="absolute inset-0 rounded-full bg-primary" transition={{ type: "spring", stiffness: 500, damping: 35 }} />
          )}
          <Icon className="relative size-4" aria-hidden />
          <span className="relative">{label}</span>
        </button>
      ))}
    </div>
  );
}
