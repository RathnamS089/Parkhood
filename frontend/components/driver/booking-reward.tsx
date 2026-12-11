"use client";
import Link from "next/link";
import { useState } from "react";
import { ChevronRight, Gift } from "lucide-react";
import { useAsync } from "@/driver/hooks/use-async";
import { formatINR } from "@/driver/lib/money";
import { rewardsService } from "@/driver/services";
import type { ScratchCard as Card } from "@shared/driver/types";
import { cardStatusText, ScratchCard } from "./scratch-card";

const scratch = (id: string) => rewardsService.scratch(id);

/**
 * The scratch card a paid booking earned. Unopened, it sits on the booking
 * ready to scratch (straight after payment, that's the first thing shown);
 * opened, it shrinks to a line that links to Rewards.
 */
export function BookingReward({ bookingId, status }: { bookingId: string; status: string }) {
  const q = useAsync(() => (rewardsService.enabled ? rewardsService.cardForBooking(bookingId) : Promise.resolve(null)), [bookingId, status]);
  // Opened here: keep the big card on screen so the reveal can play.
  const [opened, setOpened] = useState(false);
  const c = q.data;
  if (!c) return null;
  if ((opened || !c.scratched) && (c.status === "pending" || c.status === "available")) {
    return (
      <section aria-labelledby="pf-reward-title" className="flex flex-col items-center gap-4 rounded-2xl border border-border bg-card px-4 py-6 text-center sm:flex-row sm:items-center sm:gap-6 sm:px-6 sm:text-left">
        <ScratchCard card={c} onScratch={scratch} onRevealed={(x: Card) => { setOpened(true); q.setData(x); }} size="lg" className="max-w-[240px] shrink-0" />
        <div className="min-w-0">
          <h2 id="pf-reward-title" className="text-[20px] font-semibold tracking-[-0.015em]">{c.scratched && c.amount_paise != null ? `${formatINR(c.amount_paise)} cashback is yours` : "You won a scratch card"}</h2>
          <p className="mt-1 text-[15px] text-muted-foreground">{!c.scratched ? "Scratch it to see your cashback. It unlocks after you check out, and you can use it on your next booking." : c.status === "pending" ? "It unlocks when you check out. Then use it on your next booking." : "It's in your ParkFee cash. Use it on your next booking."}</p>
          <Link href="/rewards" className="mt-3 inline-flex items-center gap-1 text-[15px] font-medium text-accent-text">All rewards<ChevronRight className="size-4" /></Link>
        </div>
      </section>
    );
  }
  return (
    <Link href="/rewards" className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 transition-colors hover:bg-muted/50">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-text"><Gift className="size-5" strokeWidth={1.8} /></span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{c.amount_paise != null ? `${formatINR(c.amount_paise)} cashback` : "Scratch card"}</span>
        <span className="block truncate text-[13px] text-muted-foreground">{cardStatusText(c)}</span>
      </span>
      <ChevronRight className="size-4 text-muted-foreground" />
    </Link>
  );
}
