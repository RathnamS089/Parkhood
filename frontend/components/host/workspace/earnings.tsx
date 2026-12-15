"use client";

import Link from "next/link";
import { ArrowDownToLine, ChevronRight, Landmark, ReceiptText } from "lucide-react";
import { useState } from "react";
import {
  chartDays, COMMISSION_BPS, entriesBetween, formatDate, localDate, money, monthOffset, net, PAYOUT_HOLD_HOURS, totalNet, weekStart, type Entry, type Payout, type Workspace,
} from "@shared/owner/domain";
import { isMock, payoutService } from "@/host/services";
import type { Run } from "./dashboard";
import { Badge, Button, ButtonLink, EarningsChart, EmptyState, Field, InlineMessage, PageTitle, SectionTitle } from "./ui";

const filters = ["Today", "This week", "This month", "Custom range"] as const;
type Filter = (typeof filters)[number];

function usePeriod() {
  const today = localDate();
  const [period, setPeriod] = useState<Filter>("This month");
  const [start, setStart] = useState(monthOffset(today, 0));
  const [end, setEnd] = useState(today);
  const from = period === "Today" ? today : period === "This week" ? weekStart(today) : period === "This month" ? monthOffset(today, 0) : start;
  const to = period === "Custom range" ? end : today;
  const valid = Boolean(from && to && from <= to);
  return { period, setPeriod, start, setStart, end, setEnd, from, to, valid };
}

function PeriodFilter({ state }: { state: ReturnType<typeof usePeriod> }) {
  return <div className="period-filter">
    <div className="segmented" aria-label="Earnings period">{filters.map(filter => <button key={filter} aria-pressed={state.period === filter}
      className={state.period === filter ? "selected" : ""} onClick={() => state.setPeriod(filter)}>{filter}</button>)}</div>
    {state.period === "Custom range" && <div className="form-grid date-filter"><Field label="From"><input type="date" value={state.start} onChange={event => state.setStart(event.target.value)} /></Field>
      <Field label="To"><input type="date" value={state.end} onChange={event => state.setEnd(event.target.value)} /></Field></div>}
    {!state.valid && <InlineMessage type="error">Select both dates with the end date on or after the start.</InlineMessage>}
  </div>;
}

export function Revenue({ data }: { data: Workspace }) {
  const range = usePeriod();
  const selected = range.valid ? entriesBetween(data.entries, range.from, range.to) : [];
  const today = localDate();
  const sums = [
    ["Today", totalNet(entriesBetween(data.entries, today, today))],
    ["This week", totalNet(entriesBetween(data.entries, weekStart(today), today))],
    ["All time", totalNet(data.entries)],
  ] as const;
  const fees = selected.reduce((sum, entry) => sum + entry.commissionPaise, 0);
  const refunds = selected.reduce((sum, entry) => sum + entry.refundPaise, 0);
  const settled = totalNet(data.entries.filter(entry => entry.status === "settled"));
  return <>
    <PageTitle title="Earnings" subtitle={`What you keep after the ParkFee fee (${(data.payout.commissionBps ?? COMMISSION_BPS) / 100}% of the parking fee) and any refunds.`} />
    {isMock && <InlineMessage>Demo earnings and settlements. All amounts are sample data.</InlineMessage>}
    <div className="stat-strip">{sums.map(([label, amount]) => <div className="stat" key={label}><span className="stat-label">{label}</span><strong className="stat-value">{money(amount)}</strong></div>)}</div>
    <div className="dashboard-grid">
      <section className="card detail-card earnings-chart">
        <SectionTitle title="Earnings by day" />
        <PeriodFilter state={range} />
        <div className="chart-total"><strong>{money(totalNet(selected))}</strong>{range.valid && <span>{range.period === "Custom range" ? "in this range" : range.period.toLowerCase()}</span>}</div>
        {range.valid && <EarningsChart data={chartDays(selected, range.from, range.to)} height={250} />}
      </section>
      <aside className="card detail-card action-card">
        <SectionTitle title="Balance" />
        <BalanceLine label="Ready to pay out" amount={data.payout.eligiblePaise} />
        <BalanceLine label="Not ready yet" amount={data.payout.pendingPaise} />
        {!!data.payout.inPayoutPaise && <BalanceLine label="Requested" amount={data.payout.inPayoutPaise} />}
        <BalanceLine label="Paid out" amount={data.payout.paidPaise ?? settled} />
        <ButtonLink href="/host/payouts" variant="secondary"><Landmark size={16} /> Payouts</ButtonLink>
        <dl className="definition-grid"><div><dt>ParkFee fee</dt><dd>{money(fees)}</dd></div><div><dt>Refunds</dt><dd>{money(refunds)}</dd></div></dl>
      </aside>
    </div>
    <section className="card detail-card transactions-card"><SectionTitle title="Latest transactions" href="/host/transactions" linkLabel="All transactions" />
      <TransactionList data={data} entries={selected.slice().sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5)} />
    </section>
  </>;
}

function BalanceLine({ label, amount }: { label: string; amount: number }) {
  return <div className="balance-line"><span>{label}</span><strong>{money(amount)}</strong></div>;
}

const entryLabels: Record<Entry["status"], string> = { available: "Ready to pay out", pending: "Not ready yet", in_payout: "Requested", settled: "Paid out", reversed: "Refunded" };
const entryTones: Record<Entry["status"], "green" | "amber" | "neutral" | "red" | "blue"> = { available: "green", pending: "amber", in_payout: "blue", settled: "neutral", reversed: "red" };
const payoutLabels: Record<Payout["status"], string> = { processing: "Processing", settled: "Paid out", failed: "Failed" };

function TransactionList({ data, entries }: { data: Workspace; entries: Entry[] }) {
  if (!entries.length) return <EmptyState title="No transactions in this period" icon={<ReceiptText size={21} />} />;
  const anyRefund = entries.some(item => item.refundPaise > 0);
  return <div className="table-scroll"><table className="owner-table"><thead><tr><th scope="col">Booking</th><th scope="col">Date</th><th scope="col" className="num">Paid by driver</th>
    <th scope="col" className="num">ParkFee fee</th>{anyRefund && <th scope="col" className="num">Refund</th>}<th scope="col" className="num">You earn</th><th scope="col">Status</th></tr></thead>
    <tbody>{entries.map(item => {
      const booking = data.bookings.find(entry => entry.id === item.bookingId);
      const space = data.listings.find(entry => entry.id === item.listingId);
      return <tr key={item.id}><td><Link href={"/host/bookings/" + item.bookingId}>{booking?.customer.name ?? item.description}<small>{[space?.title, item.reference].filter(Boolean).join(" · ")}</small></Link></td>
        <td>{formatDate(item.at)}</td><td className="num">{money(item.grossPaise)}</td><td className="num">{money(item.commissionPaise)}</td>{anyRefund && <td className="num">{item.refundPaise ? money(item.refundPaise) : "–"}</td>}<td className="num"><strong>{money(net(item))}</strong></td>
        <td><Badge tone={entryTones[item.status] ?? "neutral"}>{entryLabels[item.status] ?? item.status}</Badge></td></tr>;
    })}</tbody></table></div>;
}

export function Transactions({ data }: { data: Workspace }) {
  const state = usePeriod();
  const filtered = state.valid ? entriesBetween(data.entries, state.from, state.to).sort((a, b) => b.at.localeCompare(a.at)) : [];
  return <>
    <PageTitle title="Transactions" back={{ href: "/host/revenue", label: "Earnings" }} />
    <section className="card detail-card"><PeriodFilter state={state} /><TransactionList data={data} entries={filtered} /></section>
  </>;
}

export function Payouts({ data, run, busy }: { data: Workspace; run: Run; busy: boolean }) {
  const summary = data.payout;
  const hold = summary.payoutHoldHours ?? PAYOUT_HOLD_HOURS;
  const open = summary.history.some(item => item.status === "processing");
  const blocked = !summary.account && !summary.manual ? "Add a payout account first."
    : open ? "Your last request is still being paid. You can ask again once it’s done."
      : summary.eligiblePaise <= 0 ? `Nothing is ready to pay out yet. Earnings are ready ${hold} hours after each stay ends.`
        : !summary.canRequest ? "Payout requests aren’t open for this account yet." : busy ? "Working…" : "";
  return <>
    <PageTitle title="Payouts" back={{ href: "/host/revenue", label: "Earnings" }} />
    {isMock && <InlineMessage>Demo settlement data. All amounts are sample data and no money moves.</InlineMessage>}
    <InlineMessage>A payout request is a record: ParkFee pays it to your account by bank transfer and marks it paid. Automatic bank payouts need Razorpay Route and identity checks (KYC), which aren’t set up yet.</InlineMessage>
    <div className="detail-grid">
      <section className="card detail-card">
        <SectionTitle title="Balance" /><BalanceLine label="Ready to pay out" amount={summary.eligiblePaise} />
        <BalanceLine label="Not ready yet" amount={summary.pendingPaise} />
        {!!summary.inPayoutPaise && <BalanceLine label="Requested" amount={summary.inPayoutPaise} />}
        <div className="payout-request"><Button disabled={blocked !== ""} onClick={() => void run(() => payoutService.request(), "Payout requested. ParkFee will send it to your account.")}><ArrowDownToLine size={17} /> Request payout</Button>
          {blocked && <small>{blocked}</small>}</div>
      </section>
      <aside className="card detail-card action-card"><SectionTitle title="Payout account" />
        <strong>{summary.account?.label ?? "No payout account registered"}</strong>{summary.account && <p className="body-copy">{summary.account.masked}</p>}
        {!isMock && summary.accountManagementUrl && <Button asChild variant="secondary"><a href={summary.accountManagementUrl} rel="noreferrer">Manage account <ChevronRight size={16} /></a></Button>}
      </aside>
    </div>
    <section className="card detail-card transactions-card"><SectionTitle title="Payout history" />
      {summary.history.length ? <div className="table-scroll"><table className="owner-table"><thead><tr><th scope="col">Date</th><th scope="col" className="num">Amount</th><th scope="col">Bookings</th><th scope="col">Reference</th><th scope="col">Status</th></tr></thead>
        <tbody>{summary.history.map(item => <tr key={item.id}><td>{formatDate(item.at, { day: "numeric", month: "short", year: "numeric" })}</td><td className="num"><strong>{money(item.amountPaise)}</strong></td>
          <td>{item.bookings ?? "–"}</td><td>{item.reference ?? "–"}</td>
          <td><Badge tone={item.status === "settled" ? "green" : item.status === "processing" ? "amber" : "red"}>{payoutLabels[item.status]}</Badge>
            {isMock && item.status === "processing" && <Button variant="ghost" disabled={busy} onClick={() => void run(() => payoutService.markSent(item.id), "Marked as sent (demo).")}>Mark as sent (demo)</Button>}</td></tr>)}</tbody></table></div>
        : <EmptyState title="No payouts yet" icon={<Landmark size={20} />} />}
    </section>
  </>;
}
