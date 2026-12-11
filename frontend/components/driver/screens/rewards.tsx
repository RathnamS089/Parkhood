"use client";
import Link from "next/link";
import { ArrowUpRight, CircleParking, Gift, RotateCcw } from "lucide-react";
import { isMockMode } from "@shared/driver/config";
import { useAsync } from "@/driver/hooks/use-async";
import { formatINR } from "@/driver/lib/money";
import { REWARDS } from "@/driver/lib/rewards";
import { fmtShortDate } from "@shared/driver/lib/time";
import { rewardsService } from "@/driver/services";
import type { RewardsActivity, RewardsSummary } from "@shared/driver/types";
import { cn } from "@/lib/utils";
import { CardFace, ScratchCard } from "../scratch-card";
import { AppHeader, Page } from "../shell";
import { AnimatedINR, Card, EmptyState, ErrorState, MockBadge, Section, Skeleton } from "../ui";

const scratch = (id: string) => rewardsService.scratch(id);

export function RewardsScreen() {
  const q = useAsync(() => rewardsService.summary(), []);
  const r = q.data;
  return (
    <div>
      <AppHeader title="Rewards" />
      <Page className="space-y-8 pt-3">
        {q.error ? <ErrorState message={q.error} onRetry={() => q.reload()} /> : !r ? <Loading /> : (
          <>
            <Balance r={r} />
            <Cards r={r} onRevealed={() => setTimeout(() => void q.reload(true), 1200)} />
            <History items={r.activity} />
            <p className="px-1 pb-4 text-xs leading-relaxed text-muted-foreground">
              Every paid booking earns a scratch card worth {REWARDS.minPercent}–{REWARDS.maxPercent}% of the parking charge. The cashback unlocks when you check out and lasts {REWARDS.expiryDays / 30} months. Cancelled bookings lose their card. ParkFee pays the cashback, so hosts earn the same.
              {isMockMode && <span className="mt-2 flex items-center gap-2"><MockBadge>Demo</MockBadge>Stored in this browser. No real money.</span>}
            </p>
          </>
        )}
      </Page>
    </div>
  );
}

function Loading() {
  return <div className="space-y-6"><Skeleton className="h-60 rounded-[24px]" /><div className="grid grid-cols-2 gap-3 sm:grid-cols-3"><Skeleton className="aspect-square" /><Skeleton className="aspect-square" /></div><Skeleton className="h-40" /></div>;
}

function Balance({ r }: { r: RewardsSummary }) {
  const stats = [
    ["Lifetime cashback", r.lifetime_paise],
    ["Used", r.used_paise],
    ["Unlocks after parking", r.pending_paise],
    ...(r.expired_paise > 0 ? [["Expired", r.expired_paise] as const] : []),
  ] as const;
  return (
    <section aria-label="ParkFee cash" className="overflow-hidden rounded-[24px] bg-foreground p-6 text-background md:p-8">
      <p className="text-[15px] font-medium opacity-70">ParkFee cash</p>
      <p className="mt-1 text-[48px] font-bold leading-none tracking-[-0.035em] md:text-[60px]"><AnimatedINR paise={r.balance_paise} format={formatINR} /></p>
      <p className="mt-3 text-[15px] opacity-70">
        {r.next_expiry ? `${formatINR(r.next_expiry.amount_paise)} expires ${fmtShortDate(r.next_expiry.expires_at)}. Use it at checkout.` : r.unscratched ? "Scratch your card to add cashback." : "Cashback from your bookings lands here."}
      </p>
      <dl className={cn("mt-6 grid gap-4 border-t border-background/15 pt-5", stats.length > 3 ? "grid-cols-2 md:grid-cols-4" : "grid-cols-3")}>
        {stats.map(([k, v]) => (
          <div key={k} className="min-w-0">
            <dt className="truncate text-[13px] opacity-60">{k}</dt>
            <dd className="mt-0.5 text-[17px] font-semibold tabular-nums">{formatINR(v)}</dd>
          </div>
        ))}
      </dl>
      {r.balance_paise > 0 && (
        <Link href="/" className="mt-6 inline-flex h-11 items-center rounded-full bg-background px-5 text-[15px] font-semibold text-foreground transition-opacity hover:opacity-90">Find parking</Link>
      )}
    </section>
  );
}

function Cards({ r, onRevealed }: { r: RewardsSummary; onRevealed: () => void }) {
  if (!r.cards.length) return null;
  return (
    <Section title="Scratch cards" action={r.unscratched ? <span className="text-[15px] text-muted-foreground">{r.unscratched} to open</span> : undefined}>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {r.cards.map((c) => (
          <li key={c.id} className="min-w-0">
            {/* Opened cards stay ScratchCards too, so a reveal keeps playing when the list refreshes. */}
            {c.status === "pending" || c.status === "available" || c.scratched
              ? <ScratchCard card={c} onScratch={scratch} onRevealed={onRevealed} />
              : <div className="aspect-square overflow-hidden rounded-[22px] border border-border"><CardFace card={c} /></div>}
            <p className="mt-2 truncate px-1 text-[13px] font-medium">{c.title}</p>
            <p className="truncate px-1 text-xs text-muted-foreground">{c.booking_reference ?? "Sign-up gift"}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}

const ICON = { cashback: CircleParking, welcome: Gift, returned: RotateCcw, used: ArrowUpRight } as const;
const STATUS: Record<RewardsActivity["status"], string> = { pending: "Unlocks after check-out", available: "", used: "Used", expired: "Expired", void: "Cancelled" };

function History({ items }: { items: RewardsActivity[] }) {
  return (
    <Section title="Cashback history">
      {!items.length ? (
        <Card><EmptyState icon={<Gift />} title="No cashback yet" description="Pay for a booking to get a scratch card." /></Card>
      ) : (
        <Card className="divide-y divide-border">
          {items.map((a) => {
            const Icon = ICON[a.kind];
            const spend = a.amount_paise < 0;
            const note = a.status === "available" && a.expires_at ? `Use by ${fmtShortDate(a.expires_at)}` : STATUS[a.status];
            return (
              <div key={a.id} className="flex items-center gap-3 p-4">
                <span className={cn("grid size-10 shrink-0 place-items-center rounded-full", spend ? "bg-field text-foreground" : "bg-accent-soft text-accent-text")}><Icon className="size-5" strokeWidth={1.8} /></span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{a.title}</p>
                  <p className="truncate text-[13px] text-muted-foreground">{[a.detail, fmtShortDate(a.at)].filter(Boolean).join(" · ")}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className={cn("font-semibold tabular-nums", spend ? "" : a.status === "available" ? "text-accent-text" : "text-muted-foreground", (a.status === "void" || a.status === "expired") && "line-through")}>
                    {spend ? "−" : "+"}{formatINR(Math.abs(a.amount_paise))}
                  </p>
                  {note && !spend && <p className="text-xs text-muted-foreground">{note}</p>}
                </div>
              </div>
            );
          })}
        </Card>
      )}
    </Section>
  );
}
