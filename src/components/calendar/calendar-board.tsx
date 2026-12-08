"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import { cn, formatIST } from "@/lib/utils";

export interface Span { start: string; end: string }
export interface BookingSpan extends Span { code: string; status: string; space: string }
export interface ExceptionSpan extends Span { id: string; kind: "blocked" | "open"; reason: string | null }

const DAY_MS = 86_400_000;
const IST_OFFSET = "+05:30";

function dayStart(date: string) { return new Date(`${date}T00:00:00${IST_OFFSET}`).getTime(); }

/** Clip spans to one IST day and return [left%, width%] segments. */
function segs<T extends Span>(spans: T[], date: string) {
  const d0 = dayStart(date), d1 = d0 + DAY_MS;
  return spans.flatMap((s) => {
    const a = Math.max(d0, new Date(s.start).getTime()), b = Math.min(d1, new Date(s.end).getTime());
    return b > a ? [{ ...s, left: ((a - d0) / DAY_MS) * 100, width: ((b - a) / DAY_MS) * 100 }] : [];
  });
}

const HOURS = [0, 6, 12, 18, 24];

export function CalendarBoard({
  listingId, days, open, bookings, exceptions,
}: { listingId: string; days: string[]; open: Span[]; bookings: BookingSpan[]; exceptions: ExceptionSpan[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const blocked = useMemo(() => exceptions.filter((e) => e.kind === "blocked"), [exceptions]);

  async function addException(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const date = String(f.get("date")), from = String(f.get("from")), to = String(f.get("to"));
    const start = `${date}T${from}:00${IST_OFFSET}`;
    // "to" at or before "from" means the next day.
    const endDate = to <= from ? new Date(dayStart(date) + DAY_MS).toISOString().slice(0, 10) : date;
    const end = `${endDate}T${to}:00${IST_OFFSET}`;
    setBusy(true);
    setErr(null);
    const res = await fetch(`/api/host/listings/${listingId}/exceptions`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: f.get("kind"), starts_at: start, ends_at: end, reason: f.get("reason") }),
    });
    const body = await res.json().catch(() => null);
    setBusy(false);
    if (!res.ok) { setErr(body?.error?.message ?? "Could not save"); return; }
    toast.success(f.get("kind") === "blocked" ? "Time blocked off" : "Extra time opened");
    form.reset();
    router.refresh();
  }

  async function removeException(id: string) {
    const res = await fetch(`/api/host/listings/${listingId}/exceptions/${id}`, { method: "DELETE" });
    const body = await res.json().catch(() => null);
    if (!res.ok) return toast.error(body?.error?.message ?? "Could not remove");
    router.refresh();
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
      <Card className="p-4 sm:p-5">
        <div className="mb-3 grid grid-cols-[4.5rem_1fr] items-end gap-3">
          <span />
          <div className="relative h-4 font-mono text-[10px] text-muted-foreground">
            {HOURS.map((h) => <span key={h} className="absolute -translate-x-1/2" style={{ left: `${(h / 24) * 100}%` }}>{h === 24 ? "" : `${h}:00`}</span>)}
          </div>
        </div>
        <ol className="space-y-2">
          {days.map((date, i) => {
            const label = formatIST(`${date}T12:00:00${IST_OFFSET}`, { weekday: "short", day: "numeric", month: "short" });
            return (
              <motion.li key={date} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.02 }} className="grid grid-cols-[4.5rem_1fr] items-center gap-3">
                <span className={cn("font-mono text-xs", i === 0 && "font-bold text-accent-text")}>{i === 0 ? "Today" : label}</span>
                <div className="relative h-9 overflow-hidden rounded-xl bg-muted">
                  {HOURS.slice(1, -1).map((h) => <span key={h} className="absolute inset-y-0 w-px bg-foreground/10" style={{ left: `${(h / 24) * 100}%` }} />)}
                  {segs(open, date).map((s, j) => <span key={`o${j}`} className="absolute inset-y-1 rounded-lg bg-pop/70" style={{ left: `${s.left}%`, width: `${s.width}%` }} title="Open for booking" />)}
                  {segs(blocked, date).map((s) => (
                    <span key={s.id} className="absolute inset-y-0 bg-[repeating-linear-gradient(135deg,var(--ink)_0_2px,transparent_2px_7px)] opacity-40" style={{ left: `${s.left}%`, width: `${s.width}%` }} title={`Blocked${s.reason ? `: ${s.reason}` : ""}`} />
                  ))}
                  {segs(bookings, date).map((b, j) => (
                    <span key={`b${j}`} className="absolute inset-y-1 flex items-center overflow-hidden rounded-lg bg-deep px-1.5 font-mono text-[10px] text-paper shadow-[2px_2px_0_var(--ink)]" style={{ left: `${b.left}%`, width: `${b.width}%` }}
                      title={`${b.code} · ${b.space} · ${formatIST(b.start, { timeStyle: "short" })}–${formatIST(b.end, { timeStyle: "short" })}`}>
                      {b.width > 8 ? b.code : ""}
                    </span>
                  ))}
                </div>
              </motion.li>
            );
          })}
        </ol>
        <div className="mt-4 flex flex-wrap gap-4 font-mono text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1.5"><span className="size-3 rounded bg-pop/70" /> Open</span>
          <span className="flex items-center gap-1.5"><span className="size-3 rounded bg-deep" /> Booked</span>
          <span className="flex items-center gap-1.5"><span className="size-3 rounded bg-[repeating-linear-gradient(135deg,var(--ink)_0_2px,transparent_2px_5px)] opacity-50" /> Blocked</span>
        </div>
      </Card>

      <div className="space-y-4">
        <Card className="p-5">
          <form onSubmit={addException} className="space-y-3">
            <h2 className="font-display text-2xl font-extrabold leading-none">Change one day</h2>
            <Field label="What" htmlFor="kind">
              <Select id="kind" name="kind" defaultValue="blocked">
                <option value="blocked">Block off time (I need the space)</option>
                <option value="open">Open extra time</option>
              </Select>
            </Field>
            <Field label="Date" htmlFor="date"><Input id="date" name="date" type="date" required min={days[0]} defaultValue={days[0]} /></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="From" htmlFor="from"><Input id="from" name="from" type="time" required defaultValue="09:00" /></Field>
              <Field label="To" htmlFor="to"><Input id="to" name="to" type="time" required defaultValue="18:00" /></Field>
            </div>
            <Field label="Note (optional)" htmlFor="reason"><Input id="reason" name="reason" maxLength={200} placeholder="Family visiting" /></Field>
            {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950/40 dark:text-red-300">{err}</p>}
            <Button type="submit" variant="accent" loading={busy} className="w-full">Save</Button>
            <p className="text-xs text-muted-foreground">You can't block time a driver has already booked. Cancel that booking first so they get a refund.</p>
          </form>
        </Card>
        {exceptions.length > 0 && (
          <Card className="p-5">
            <h2 className="mb-3 font-display text-2xl font-extrabold leading-none">One-off changes</h2>
            <ul className="space-y-2 text-sm">
              {exceptions.map((x) => (
                <li key={x.id} className="flex items-center justify-between gap-2">
                  <span>
                    <span className={cn("mr-2 font-mono text-[11px]", x.kind === "blocked" ? "text-destructive" : "text-accent-text")}>{x.kind === "blocked" ? "BLOCKED" : "OPEN"}</span>
                    {formatIST(x.start, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })} – {formatIST(x.end, { hour: "numeric", minute: "2-digit" })}
                    {x.reason && <span className="block text-xs text-muted-foreground">{x.reason}</span>}
                  </span>
                  <Button variant="ghost" size="icon" aria-label="Remove" onClick={() => removeException(x.id)}><Trash2 /></Button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}
