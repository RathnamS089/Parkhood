"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Car, Home } from "lucide-react";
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
    <div role="radiogroup" aria-label="App mode" className="relative grid grid-cols-2 rounded-full border bg-muted p-0.5 text-sm" aria-busy={pending}>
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
            "inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3 font-medium transition-colors cursor-pointer",
            optimistic === value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Icon className="size-4" aria-hidden />
          {label}
        </button>
      ))}
    </div>
  );
}
