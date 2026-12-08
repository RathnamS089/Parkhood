import Link from "next/link";
import { cn } from "@/lib/utils";

/** ParkFee mark: an orange parking tile with a blue plate printed slightly off-register. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect x="5" y="5" width="24" height="24" rx="7" fill="var(--blue)" />
      <rect x="2" y="2" width="24" height="24" rx="7" fill="var(--orange)" />
      <path d="M10 21V8h5.2c3 0 4.8 1.6 4.8 4.2s-1.8 4.2-4.8 4.2H13.4V21z M13.4 13.8h1.6c1.1 0 1.7-.6 1.7-1.6s-.6-1.6-1.7-1.6h-1.6z" fill="var(--ink)" />
    </svg>
  );
}

export function Logo({ className, href = "/" }: { className?: string; href?: string }) {
  return (
    <Link href={href} className={cn("group inline-flex items-center gap-2.5", className)} aria-label="ParkFee home">
      <Mark className="size-8 transition-transform duration-700 ease-[cubic-bezier(.16,1,.3,1)] group-hover:-rotate-12" />
      <span className="font-display text-[26px] font-extrabold leading-none">ParkFee</span>
    </Link>
  );
}
