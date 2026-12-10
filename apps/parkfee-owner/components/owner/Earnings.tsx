"use client";

import Link from "next/link";
import { ArrowDownToLine, ArrowRight, Banknote, ChevronRight, Hourglass, IndianRupee, Landmark, ReceiptText, Wallet } from "lucide-react";
import { useState } from "react";
import {
  chartDays, entriesBetween, formatDate, localDate, money, monthOffset, net, totalNet, weekStart, type Entry, type Workspace,
} from "../../lib/owner/domain";
import { isMock, payoutService } from "../../lib/owner/services";
import type { Run } from "./Dashboard";
import { Badge, Button, ButtonLink, EmptyState, Field, InlineMessage, PageTitle, RevenueChart, SectionTitle } from "./ui";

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
    <div className="segmented" aria-label="Revenue date filter">{filters.map(filter => <button key={filter} aria-pressed={state.period === filter}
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
  const month = monthOffset(today, 0);
  const sums = [
    ["Total earnings", totalNet(data.entries)], ["Today's earnings", totalNet(entriesBetween(data.entries, today, today))],
    ["Weekly earnings", totalNet(entriesBetween(data.entries, weekStart(today), today))], ["Monthly earnings", totalNet(entriesBetween(data.entries, month, today))],
  ] as const;
  const fees = selected.reduce((sum, entry) => sum + entry.commissionPaise, 0);
  const refunds = selected.reduce((sum, entry) => sum + entry.refundPaise, 0);
  const settled = totalNet(data.entries.filter(entry => entry.status === "settled"));
  return <>
    <PageTitle title="Revenue" subtitle="Track what you earn from your parking spaces."><ButtonLink href="/payouts" variant="secondary"><Landmark size={17} /> Payouts</ButtonLink></PageTitle>
    {isMock && <InlineMessage>Demo earnings and settlements. All amounts are sample data.</InlineMessage>}
    <div className="metrics-grid earning-metrics">{sums.map(([label, amount]) => <div className="card metric" key={label}><span className="icon-tile"><IndianRupee size={18} /></span><span className="metric-label">{label}</span><strong className="metric-value">{money(amount)}</strong></div>)}</div>
    <div className="dashboard-grid">
      <section className="card detail-card earnings-chart">
        <SectionTitle title="Revenue trend" subtitle="Net earnings after fees and refunds" />
        <PeriodFilter state={range} />
        <div className="chart-total"><strong>{money(totalNet(selected))}</strong><span><i /> Net earnings</span></div>
        {range.valid && <RevenueChart data={chartDays(selected, range.from, range.to, 10)} height={250} />}
      </section>
      <aside className="card detail-card action-card">
        <SectionTitle title="Earnings balance" />
        <BalanceLine icon={<Wallet size={18} />} label="Available earnings" amount={data.payout.eligiblePaise} />
        <BalanceLine icon={<Hourglass size={18} />} label="Pending earnings" amount={data.payout.pendingPaise} />
        <BalanceLine icon={<Banknote size={18} />} label="Settled earnings" amount={settled} />
        <ButtonLink href="/payouts"><Landmark size={16} /> Request payout</ButtonLink>
        <dl className="definition-grid"><div><dt>Platform commission</dt><dd>{money(fees)}</dd></div><div><dt>Refund deductions</dt><dd>{money(refunds)}</dd></div></dl>
      </aside>
    </div>
    <section className="card detail-card transactions-card"><SectionTitle title="Transaction history" subtitle="Latest records in the selected period" />
      <TransactionList entries={selected.slice().sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5)} />
      <div><ButtonLink href="/transactions" variant="secondary">View transactions <ArrowRight size={16} /></ButtonLink></div>
    </section>
  </>;
}

function BalanceLine({ icon, label, amount }: { icon: React.ReactNode; label: string; amount: number }) {
  return <div className="balance-line"><span className="icon-tile tile-plain">{icon}</span><span>{label}</span><strong>{money(amount)}</strong></div>;
}

function TransactionList({ entries }: { entries: Entry[] }) {
  if (!entries.length) return <EmptyState title="No transactions in this period" icon={<ReceiptText size={21} />} />;
  return <div className="table-scroll"><table className="owner-table"><thead><tr><th scope="col">Transaction</th><th scope="col">Date</th><th scope="col">Gross</th>
    <th scope="col">Commission</th><th scope="col">Refunds</th><th scope="col">Net</th><th scope="col">Status</th></tr></thead>
    <tbody>{entries.map(item => <tr key={item.id}><td><Link href={"/bookings/" + item.bookingId}>{item.description}<small>{item.reference}</small></Link></td>
      <td>{formatDate(item.at)}</td><td>{money(item.grossPaise)}</td><td>{money(item.commissionPaise)}</td><td>{money(item.refundPaise)}</td><td><strong>{money(net(item))}</strong></td>
      <td><Badge tone={item.status === "available" ? "green" : item.status === "pending" ? "amber" : "neutral"}>{item.status}</Badge></td></tr>)}</tbody></table></div>;
}

export function Transactions({ data }: { data: Workspace }) {
  const state = usePeriod();
  const filtered = state.valid ? entriesBetween(data.entries, state.from, state.to).sort((a, b) => b.at.localeCompare(a.at)) : [];
  return <>
    <PageTitle title="Transactions" subtitle="Review earnings, commission and refund deductions." back={{ href: "/revenue", label: "Revenue" }} />
    <section className="card detail-card"><PeriodFilter state={state} /><TransactionList entries={filtered} /></section>
  </>;
}

export function Payouts({ data, run, busy }: { data: Workspace; run: Run; busy: boolean }) {
  const summary = data.payout;
  return <>
    <PageTitle title="Payouts" subtitle="Review your balance, registered account and settlements." back={{ href: "/revenue", label: "Revenue" }} />
    {isMock && <InlineMessage>Demo settlement data. Payout requests become available when an authorised payment provider is configured.</InlineMessage>}
    <div className="detail-grid">
      <section className="card detail-card">
        <SectionTitle title="Settlement balance" /><BalanceLine icon={<Wallet size={18} />} label="Eligible earnings" amount={summary.eligiblePaise} />
        <BalanceLine icon={<Hourglass size={18} />} label="Pending settlement" amount={summary.pendingPaise} />
        <div><Button disabled={busy || isMock || !summary.canRequest || summary.eligiblePaise <= 0} onClick={() => void run(() => payoutService.request(), "Payout request submitted.")}><ArrowDownToLine size={17} /> Request payout</Button></div>
      </section>
      <aside className="card detail-card action-card"><SectionTitle title="Payout account" /><span className="icon-tile"><Landmark size={20} /></span>
        <strong>{summary.account?.label ?? "No payout account registered"}</strong>{summary.account && <p className="body-copy">{summary.account.masked}</p>}
        {!isMock && summary.accountManagementUrl && <Button asChild variant="secondary"><a href={summary.accountManagementUrl} rel="noreferrer">Manage account <ChevronRight size={16} /></a></Button>}
      </aside>
    </div>
    <section className="card detail-card transactions-card"><SectionTitle title="Settlement history" />
      {summary.history.length ? <div className="table-scroll"><table className="owner-table"><thead><tr><th scope="col">Date</th><th scope="col">Amount</th><th scope="col">Status</th></tr></thead>
        <tbody>{summary.history.map(item => <tr key={item.id}><td>{formatDate(item.at, { day: "numeric", month: "short", year: "numeric" })}</td><td><strong>{money(item.amountPaise)}</strong></td>
          <td><Badge tone={item.status === "settled" ? "green" : item.status === "processing" ? "amber" : "red"}>{item.status}</Badge></td></tr>)}</tbody></table></div>
        : <EmptyState title="No settlements yet" icon={<Landmark size={20} />} />}
    </section>
  </>;
}
