import Link from "next/link";
import { cn } from "@/lib/utils";

export function Logo({ className, href = "/" }: { className?: string; href?: string }) {
  return (
    <Link href={href} className={cn("inline-flex items-center gap-2 font-semibold tracking-tight", className)} aria-label="ParkFee home">
      <span className="grid size-8 place-items-center rounded-md bg-primary text-primary-foreground text-sm font-bold">P</span>
      <span className="text-lg">
        Park<span className="text-accent">Fee</span>
      </span>
    </Link>
  );
}
