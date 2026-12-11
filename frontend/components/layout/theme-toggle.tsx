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
    <div role="radiogroup" aria-label="Theme" className="inline-flex rounded-full border-2 border-foreground p-0.5">
      {OPTIONS.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={current === value}
          aria-label={label}
          onClick={() => choose(value)}
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold cursor-pointer",
            current === value ? "bg-primary text-primary-foreground" : "text-foreground/70 hover:text-foreground",
          )}
        >
          <Icon className="size-4" aria-hidden />
          {showLabels && label}
        </button>
      ))}
    </div>
  );
}
