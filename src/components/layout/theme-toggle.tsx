"use client";
import { useTheme } from "next-themes";
import { Monitor, Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";

const OPTIONS = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "System", Icon: Monitor },
] as const;

const subscribe = () => () => {};
function useMounted() {
  return useSyncExternalStore(subscribe, () => true, () => false);
}

/** Segmented control: light / dark / follow system. Optionally persists to the profile. */
export function ThemeToggle({ persist = false, showLabels = false }: { persist?: boolean; showLabels?: boolean }) {
  const { theme, setTheme } = useTheme();
  const mounted = useMounted();
  const current = mounted ? theme : undefined;

  function choose(value: (typeof OPTIONS)[number]["value"]) {
    setTheme(value);
    if (persist) {
      void fetch("/api/me", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ theme: value }) });
    }
  }

  return (
    <div role="radiogroup" aria-label="Theme" className="inline-flex rounded-md border p-0.5">
      {OPTIONS.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={current === value}
          aria-label={label}
          onClick={() => choose(value)}
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-[calc(var(--radius)-6px)] px-2 text-xs cursor-pointer",
            current === value ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Icon className="size-4" aria-hidden />
          {showLabels && label}
        </button>
      ))}
    </div>
  );
}
