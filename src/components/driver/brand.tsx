import Link from "next/link";
import { cn } from "@/lib/utils";

/** Driver app mark: an emerald tile with a P. */
export function AppMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="9" fill="var(--primary)" />
      <path d="M11 24V8h6.2c3.6 0 5.8 2 5.8 5.1s-2.2 5.1-5.8 5.1H14.6V24zM14.6 15.2h2.3c1.5 0 2.4-.8 2.4-2.1S18.4 11 16.9 11h-2.3z" fill="var(--primary-foreground)" />
    </svg>
  );
}

export function AppLogo({ className, href = "/" }: { className?: string; href?: string }) {
  return (
    <Link href={href} className={cn("inline-flex items-center gap-2", className)} aria-label="ParkFee home">
      <AppMark className="size-8" />
      <span className="text-lg font-bold tracking-tight">ParkFee</span>
    </Link>
  );
}
