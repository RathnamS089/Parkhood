import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";
import { cn } from "@/lib/utils";

/** ParkFee mark: a pin with a P on a folded map (shared with the driver app). */
export function Mark({ className }: { className?: string }) {
  return <BrandMark className={className} />;
}

export function Logo({ className, href = "/" }: { className?: string; href?: string }) {
  return (
    <Link href={href} className={cn("group inline-flex items-center gap-2.5", className)} aria-label="ParkFee home">
      <Mark className="size-9 transition-transform duration-700 ease-[cubic-bezier(.16,1,.3,1)] group-hover:-rotate-12" />
      <span className="text-[19px] font-semibold leading-none tracking-[-0.02em]">Park<span className="font-normal">Fee</span></span>
    </Link>
  );
}
