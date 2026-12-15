"use client";
import Link from "next/link";
import { Car, Home } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AppMode } from "@shared/types/db";

/**
 * Driver / Host: one account, one login, two modes. Hosting is /host and
 * everything else is driving, so the switch is two links. Someone who doesn't
 * host yet lands on the "Start hosting" step there.
 */
export function ModeSwitch({ mode, className, compact = false }: { mode: AppMode; className?: string; compact?: boolean }) {
  return (
    <nav aria-label="Switch mode" className={cn("inline-flex h-9 shrink-0 items-center rounded-full bg-field p-0.5 text-sm", className)}>
      {([
        ["driver", "Driver", "/", Car],
        ["host", "Host", "/host", Home],
      ] as const).map(([value, label, href, Icon]) => (
        <Link
          key={value}
          href={href}
          aria-current={mode === value ? "true" : undefined}
          aria-label={compact ? label : undefined}
          title={compact ? label : undefined}
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-full px-3 font-medium transition-colors duration-200",
            compact && "max-lg:px-2.5",
            mode === value ? "bg-background text-foreground shadow-[0_1px_3px_rgb(0_0_0/0.12)] dark:bg-card" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Icon className="size-4" aria-hidden />
          {/* Compact: icons only until there's room (the driver top bar on tablets). */}
          <span className={cn(compact && "max-lg:hidden")}>{label}</span>
        </Link>
      ))}
    </nav>
  );
}
