import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Driver app mark: a parking bay seen from above. Two painted bay lines with a
 * P parked between them, on an emerald squircle with a soft glass highlight.
 */
export function AppMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <defs>
        <linearGradient id="pf-mark-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: "color-mix(in oklab, var(--primary) 80%, white)" }} />
          <stop offset="1" style={{ stopColor: "color-mix(in oklab, var(--primary) 86%, black)" }} />
        </linearGradient>
        <linearGradient id="pf-mark-shine" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".45" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d="M16 1c9.6 0 15 5.4 15 15s-5.4 15-15 15S1 25.6 1 16 6.4 1 16 1z" fill="url(#pf-mark-fill)" />
      <path d="M16 2.2c7.4 0 12 3.2 13.3 9.1C25.6 9.6 21 8.8 16 8.8S6.4 9.6 2.7 11.3C4 5.4 8.6 2.2 16 2.2z" fill="url(#pf-mark-shine)" />
      <rect x="7.2" y="8.5" width="1.9" height="15" rx=".95" fill="#fff" opacity=".55" />
      <rect x="22.9" y="8.5" width="1.9" height="15" rx=".95" fill="#fff" opacity=".55" />
      <path d="M12.4 23.5V9h4.9c3.3 0 5.3 1.9 5.3 4.8s-2 4.8-5.3 4.8h-1.6v4.9zm3.3-7.6h1.4c1.4 0 2.2-.8 2.2-2.1s-.8-2.1-2.2-2.1h-1.4z" fill="#fff" />
    </svg>
  );
}

export function AppLogo({ className, href = "/" }: { className?: string; href?: string }) {
  return (
    <Link href={href} className={cn("inline-flex items-center gap-2 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring", className)} aria-label="ParkFee home">
      <AppMark className="size-8 drop-shadow-[0_1px_2px_rgb(0_0_0/0.18)]" />
      <span className="text-[17px] font-semibold tracking-[-0.02em]">Park<span className="font-normal">Fee</span></span>
    </Link>
  );
}
