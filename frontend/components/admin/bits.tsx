"use client";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Check, X } from "lucide-react";
import { isMockMode } from "@shared/driver/config";
import { formatINR } from "@/driver/lib/money";
import type { PaymentsStatus } from "@shared/admin/types";
import { cn } from "@/lib/utils";
import { Badge, Card, Notice, type Tone } from "@/components/driver/ui";

export const inr = (p: number) => formatINR(p, { decimals: false });

/** "3 min ago", "5 h ago", "2 days ago". */
export function ago(iso: string, now = Date.now()) {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h} h ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

export function AdminHeader({ title, subtitle, actions }: { title: string; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[28px] font-bold leading-tight tracking-[-0.02em] md:text-[34px]">{title}</h1>
        {subtitle && <p className="mt-1 text-[15px] text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Mock mode: says plainly which numbers are invented. */
export function DemoNote({ children }: { children?: React.ReactNode }) {
  if (!isMockMode) return null;
  return (
    <Notice tone="mock" title="Demo data" className="mb-6">
      {children ?? "Listings waiting for review, other drivers' bookings and payouts are invented. What you do here changes this browser's demo store only."}
    </Notice>
  );
}

/** A row of numbers in one card, divided by hairlines. Each can link to its page. */
export function StatRow({ items, className }: { items: { label: string; value: React.ReactNode; href?: string; hint?: string; tone?: "attention" }[]; className?: string }) {
  return (
    <Card className={cn("grid grid-cols-2 divide-border overflow-hidden sm:grid-cols-3 lg:flex lg:divide-x", className)}>
      {items.map((it) => {
        const body = (
          <>
            <span className={cn("block text-[28px] font-semibold tabular-nums tracking-[-0.02em]", it.tone === "attention" && "text-accent-text")}>{it.value}</span>
            <span className="block text-[13px] text-muted-foreground">{it.label}</span>
            {it.hint && <span className="mt-0.5 block text-xs text-muted-foreground/80">{it.hint}</span>}
          </>
        );
        const cls = "block min-w-0 flex-1 border-b border-border px-5 py-4 lg:border-b-0";
        return it.href
          ? <Link key={it.label} href={it.href} className={cn(cls, "transition-colors hover:bg-field")}>{body}</Link>
          : <div key={it.label} className={cls}>{body}</div>;
      })}
    </Card>
  );
}

const STATUS_TONE: Record<string, Tone> = {
  pending: "warning", open: "warning", investigating: "info", due: "warning", on_hold: "danger",
  approved: "success", resolved: "success", paid_up: "success", active: "success", captured: "success", confirmed: "success", completed: "neutral",
  rejected: "danger", suspended: "danger", cancelled: "neutral", refunded: "neutral", partially_refunded: "info", no_show: "neutral",
  payment_pending: "warning", expired: "neutral", failed: "danger", refund_pending: "warning",
};
const STATUS_LABEL: Record<string, string> = {
  pending: "Waiting", open: "Open", investigating: "Investigating", resolved: "Refunded", rejected: "Rejected", approved: "Approved",
  due: "Payout due", on_hold: "On hold", paid_up: "Paid up", active: "Active", suspended: "Suspended", captured: "Paid",
  refunded: "Refunded", partially_refunded: "Part refunded", refund_pending: "Refund pending", payment_pending: "On hold",
  confirmed: "Confirmed", completed: "Completed", cancelled: "Cancelled", no_show: "No-show", expired: "Expired", failed: "Failed",
};
export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return <Badge tone={STATUS_TONE[status] ?? "neutral"}>{label ?? STATUS_LABEL[status] ?? status.replace(/_/g, " ")}</Badge>;
}

export function Check2({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2 text-sm">
      <span className={cn("mt-0.5 grid size-4 shrink-0 place-items-center rounded-full", ok ? "bg-accent text-accent-foreground" : "bg-destructive text-white")} aria-hidden>
        {ok ? <Check className="size-3" strokeWidth={3} /> : <X className="size-3" strokeWidth={3} />}
      </span>
      <span className={ok ? "" : "font-medium"}>{children}<span className="sr-only">{ok ? " (passed)" : " (needs a look)"}</span></span>
    </li>
  );
}

export function KV({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2 text-sm">
      <dt className="max-w-[60%] shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

/** Razorpay gateway status from the server: what's set, never a secret. */
export function RazorpayStatus({ status }: { status: PaymentsStatus | undefined }) {
  if (!status) return <Card className="h-[228px] animate-pulse bg-field" />;
  const rzp = status.provider === "razorpay";
  const gateway = rzp ? (status.mode === "live" ? "Razorpay, live" : "Razorpay, test mode") : "Mock provider (no Razorpay keys)";
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[17px] font-semibold">Razorpay</h2>
        <StatusBadge status={rzp ? (status.mode === "live" ? "active" : "investigating") : "pending"} label={rzp ? (status.mode === "live" ? "Live" : "Test mode") : "Not connected"} />
      </div>
      <dl className="mt-2 divide-y divide-border">
        <KV label="Gateway">{gateway}</KV>
        <KV label="Key">{status.key_hint ? <code className="text-[13px]">{status.key_hint}</code> : "Not set"}</KV>
        <KV label="Bookings paid through">{status.flow === "backend" ? "Database (shared mode)" : status.flow === "demo" ? "Demo store, Razorpay test checkout" : "Simulated payment sheet"}</KV>
        <KV label="Webhook secret">{status.webhook_secret_set ? "Set" : "Not set"}</KV>
        <KV label="Refund retry job">{status.cron_secret_set ? "Set" : "Not set"}</KV>
        <KV label="Host payouts">Manual (Razorpay Route not enabled)</KV>
      </dl>
      {status.problem && <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{status.problem}</p>}
    </Card>
  );
}

/** Ticks once a second, for countdowns on the live view. */
export function useNow(everyMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}

export function useMediaQuery(q: string) {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(q);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(q).matches,
    () => false,
  );
}

/** Rupees typed by a person → paise. Empty or invalid → NaN. */
export function rupeesToPaise(v: string) {
  const n = Number(v.replace(/[,₹\s]/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : NaN;
}
