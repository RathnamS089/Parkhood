import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";
import { cn } from "@/lib/utils";

export function AppLogo({ className, href = "/" }: { className?: string; href?: string }) {
  return (
    <Link href={href} className={cn("inline-flex items-center gap-2 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring", className)} aria-label="ParkFee home">
      <BrandMark className="size-9" />
      <span className="text-[17px] font-semibold tracking-[-0.02em]">Park<span className="font-normal">Fee</span></span>
    </Link>
  );
}
