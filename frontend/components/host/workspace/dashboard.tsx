"use client";

import Link from "next/link";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Banknote, CalendarDays, CheckCircle2, ChevronDown, CircleParking, KeyRound, MapPin, Plus } from "lucide-react";
import { useState } from "react";
import {
  atLocal, canAct, chartDays, checkInWindow, collectNow, dateOffset, entriesBetween, displayPlate, formatDate, formatTime, localDate,
  money, monthOffset, overlaps, totalCollected, zone, type Booking, type Listing, type Workspace,
} from "@shared/owner/domain";
import { bookingService, parkingService } from "@/host/services";
import { Avatar, Button, ButtonLink, DateStamp, EarningsChart, EmptyState, ListingBadge, PageTitle, PhotoView, SectionTitle, Toggle, VehicleLine } from "./ui";

export type Run = (action: () => Promise<unknown>, message?: string) => Promise<boolean>;

function greetingFor(now: number) {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: zone }).format(now));
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

function arrivesIn(startsAt: string, now: number) {
  const minutes = Math.round((Date.parse(startsAt) - now) / 60_000);
  if (minutes < 0) return minutes > -60 ? -minutes + " min late" : "";
  if (minutes === 0) return "due now";
  return minutes < 60 ? "in " + minutes + " min" : "";
}

function dayLabel(value: string, today: string) {
  const day = localDate(value);
  return day === today ? "Today" : day === dateOffset(today, 1) ? "Tomorrow" : formatDate(value, { weekday: "short", day: "numeric", month: "short" });
}

function relativeDay(value: string, today: string) {
  const label = dayLabel(value, today);
  return label === "Today" || label === "Tomorrow" ? label.toLowerCase() : "on " + label;
}

export function Dashboard({ data, run, busy }: { data: Workspace; run: Run; busy: boolean }) {
  const [filter, setFilter] = useState("all");
  const [range, setRange] = useState("month");
  const [declining, setDeclining] = useState<string>();
  const listings = data.listings.filter(listing => listing.status !== "archived");
  const selected = listings.find(item => item.id === filter);
  const spaces = selected ? [selected] : listings;
  const visible = new Set(spaces.map(item => item.id));
  const bookings = data.bookings.filter(item => visible.has(item.listingId));
  const entries = data.entries.filter(item => visible.has(item.listingId));
  const [now] = useState(() => Date.now());
  const day = localDate(now);
  const month = monthOffset(day, 0);
  const priorMonth = monthOffset(day, -1);
  const lastMonth = totalCollected(entriesBetween(entries, priorMonth, dateOffset(month, -1)));
  const periodTotal = totalCollected(entriesBetween(entries, month, day));
  const priorComparable = dateOffset(priorMonth, Math.min(Number(day.slice(8)) - 1, Number(dateOffset(month, -1).slice(8)) - 1));
  const previousToDate = totalCollected(entriesBetween(entries, priorMonth, priorComparable));
  const change = previousToDate > 0 ? Math.round((periodTotal - previousToDate) / previousToDate * 100) : null;
  const occupied = bookings.filter(item => item.status === "active");
  const today = bookings.filter(item => !["cancelled", "expired", "no_show"].includes(item.status) &&
    overlaps(item.startsAt, item.endsAt, atLocal(day), atLocal(dateOffset(day, 1))));
  // A confirmed booking stays "next" until its check-in window closes, so a late driver can still be checked in from here.
  const next = bookings.filter(item => item.status === "confirmed" && checkInWindow(item).closesAt > now)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
  const laterToday = today.filter(item => item.status === "confirmed" && Date.parse(item.startsAt) > now)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const pending = bookings.filter(item => item.status === "pending_approval").sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const collect = bookings.filter(collectNow).sort((a, b) => (b.checkedInAt ?? b.startsAt).localeCompare(a.checkedInAt ?? a.startsAt));
  const bays = spaces.reduce((sum, item) => sum + item.capacity, 0);
  const chartFrom = range === "week" ? dateOffset(day, -6) : range === "prior" ? priorMonth : month;
  const chartTo = range === "prior" ? dateOffset(month, -1) : day;
  const chartValue = range === "month" ? periodTotal : range === "prior" ? lastMonth : totalCollected(entriesBetween(entries, chartFrom, chartTo));
  const firstName = data.owner.name.trim().split(/\s+/)[0] || "there";
  const nextSpace = next && listings.find(item => item.id === next.listingId);
  const checkInOpen = next && canAct(next, "check_in", now);

  return <>
    <PageTitle title={greetingFor(now) + ", " + firstName}>
      <DateStamp date={atLocal(day)} /><ButtonLink href="/host/parking/new"><Plus size={17} /> Add parking</ButtonLink>
    </PageTitle>
    <div className="overview-head">
      <h2>Today</h2>
      {listings.length > 1 && <label className="parking-selector"><CircleParking size={16} /><select aria-label="Parking space selector" value={filter} onChange={event => setFilter(event.target.value)}>
        <option value="all">All parking spaces</option>{listings.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select><ChevronDown size={14} /></label>}
    </div>
    <div className="stat-strip">
      <Link className="stat" href="/host/schedule?tab=Active"><span className="stat-label">Parked now</span>
        <strong className="stat-value">{occupied.length}<small> of {bays} {bays === 1 ? "bay" : "bays"}</small></strong>
        <span className="stat-note">{occupied.length ? occupied.map(item => item.vehicle.model).join(", ") : "No cars parked"}</span></Link>
      <Link className="stat" href="/host/schedule?view=Day"><span className="stat-label">Today’s bookings</span>
        <strong className="stat-value">{today.length}</strong>
        <span className="stat-note">{laterToday.length ? "Next at " + formatTime(laterToday[0].startsAt) : "No more arrivals today"}</span></Link>
      <Link className="stat" href={pending.length ? "#approvals" : "/host/schedule"}><span className="stat-label">Needs your approval</span>
        <strong className="stat-value">{pending.length}</strong>
        <span className="stat-note">{pending.length ? (pending.length > 1 ? "First starts " : "Starts ") + relativeDay(pending[0].startsAt, day) : "Nothing waiting"}</span></Link>
    </div>
    {collect.length > 0 && <section className="card approvals-card collect-card" id="collect" data-testid="collect-cash">
      <SectionTitle title="Collect cash" subtitle="These drivers have arrived. Mark the cash received once you have it." />
      {collect.map(booking => <CollectRow key={booking.id} booking={booking} space={listings.find(item => item.id === booking.listingId)?.title} run={run} busy={busy} />)}
    </section>}
    {pending.length > 0 && <section className="card approvals-card" id="approvals">
      <SectionTitle title="Needs your approval" />
      {pending.map(booking => <ApprovalRow key={booking.id} booking={booking} today={day} space={listings.find(item => item.id === booking.listingId)?.title}
        declining={declining === booking.id} setDeclining={value => setDeclining(value ? booking.id : undefined)} run={run} busy={busy} />)}
    </section>}
    <div className="dashboard-grid">
      <section className="card revenue-card">
        <SectionTitle title="Cash collected">
          <select className="compact-select" aria-label="Earnings period" value={range} onChange={event => setRange(event.target.value)}>
            <option value="month">This month</option><option value="week">Last 7 days</option><option value="prior">Last month</option>
          </select>
        </SectionTitle>
        <div className="chart-total"><strong>{money(chartValue)}</strong>
          {range === "month" && change !== null && <span className={change >= 0 ? "positive" : "negative"}>
            {change >= 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />} {change > 0 ? "+" : ""}{change}% on last month to date</span>}
        </div>
        <EarningsChart data={chartDays(entries, chartFrom, chartTo)} height={205} />
        <Link className="card-footer-link" href="/host/revenue">Earnings and cash <ArrowRight size={16} /></Link>
      </section>
      <section className="card next-card">
        <SectionTitle title="Next arrival" />
        {next ? <div className="next-details">
            <div className="next-person"><Avatar size={44} initials={next.customer.initials} src={next.customer.avatar} />
              <div><strong>{next.customer.name}</strong><VehicleLine booking={next} /></div></div>
            <div className="next-lines">
              <span><CalendarDays size={15} /> {dayLabel(next.startsAt, day)} · {formatTime(next.startsAt)} – {formatTime(next.endsAt)}
                {arrivesIn(next.startsAt, now) && <em>{arrivesIn(next.startsAt, now)}</em>}</span>
              <span><MapPin size={15} /> {nextSpace?.title} · Bay {next.bay}</span>
            </div>
            {checkInOpen ? <ButtonLink href={"/host/bookings/" + next.id + "/check-in"} className="next-action"><KeyRound size={16} /> Check in {next.customer.name.split(" ")[0]}</ButtonLink>
              : <p className="next-hint">Check-in opens at {formatTime(checkInWindow(next).opensAt)}{localDate(checkInWindow(next).opensAt) === day ? "" : ", " + formatDate(checkInWindow(next).opensAt)}.</p>}
          </div> : <EmptyState title="No upcoming arrivals" icon={<CalendarDays size={20} />}><Link className="text-link" href="/host/schedule">Open schedule <ArrowRight size={15} /></Link></EmptyState>}
        {next && <Link className="card-footer-link" href={"/host/bookings/" + next.id}>Booking details <ArrowRight size={16} /></Link>}
      </section>
    </div>
    <section className="card spaces-card">
      <SectionTitle title="Your spaces" href="/host/parking" linkLabel="My parking" />
      {listings.length ? listings.map(listing => <SpaceRow key={listing.id} listing={listing} run={run} busy={busy} />)
        : <EmptyState title="Add your first space" icon={<CircleParking size={20} />}><Link className="text-link" href="/host/parking/new">Add parking <ArrowRight size={15} /></Link></EmptyState>}
    </section>
  </>;
}

function ApprovalRow({ booking, today, space, declining, setDeclining, run, busy }: {
  booking: Booking; today: string; space?: string; declining: boolean; setDeclining: (value: boolean) => void; run: Run; busy: boolean;
}) {
  return <div className="approval-row">
    <Avatar initials={booking.customer.initials} src={booking.customer.avatar} />
    <div className="booking-person"><Link href={"/host/bookings/" + booking.id}><strong>{booking.customer.name}</strong></Link><span>{booking.vehicle.model} · {displayPlate(booking.vehicle.plate_masked)}</span></div>
    <div className="booking-time"><strong>{dayLabel(booking.startsAt, today)} · {formatTime(booking.startsAt)} – {formatTime(booking.endsAt)}</strong><span>{space} · Bay {booking.bay}{booking.answerBy ? " · Accept by " + formatTime(booking.answerBy) : ""}</span></div>
    <strong className="booking-price" title="Paid to you in cash on arrival">{money(booking.cash.amountPaise)}<small> cash</small></strong>
    <div className="approval-actions">{declining ? <>
        <span>Decline this request?</span>
        <Button variant="ghost" disabled={busy} onClick={() => setDeclining(false)}>Keep</Button>
        <Button variant="danger" disabled={busy} onClick={() => void run(() => bookingService.action(booking.id, "reject"), "Request declined. The driver has been told.")}>Decline</Button>
      </> : <>
        <Button variant="secondary" disabled={busy} onClick={() => setDeclining(true)}>Decline</Button>
        <Button disabled={busy} onClick={() => void run(() => bookingService.action(booking.id, "approve"), "Booking accepted. The driver pays you in cash on arrival.")}>Accept</Button>
      </>}</div>
  </div>;
}

/** A driver who has checked in and owes cash: the arrival notification, on the dashboard. */
function CollectRow({ booking, space, run, busy }: { booking: Booking; space?: string; run: Run; busy: boolean }) {
  const name = booking.customer.name.split(" ")[0];
  const amount = money(booking.cash.amountPaise);
  return <div className="approval-row">
    <Avatar initials={booking.customer.initials} src={booking.customer.avatar} />
    <div className="booking-person"><Link href={"/host/bookings/" + booking.id}><strong>{booking.customer.name}</strong></Link><span>{booking.vehicle.model} · {displayPlate(booking.vehicle.plate_masked)}</span></div>
    <div className="booking-time"><strong><Banknote size={15} /> Arrived{booking.checkedInAt ? " " + formatTime(booking.checkedInAt) : ""}: collect {amount} cash</strong><span>{space} · Bay {booking.bay}</span></div>
    <strong className="booking-price">{amount}</strong>
    <div className="approval-actions">
      <ButtonLink href={"/host/bookings/" + booking.id} variant="secondary">Not received?</ButtonLink>
      <Button disabled={busy} onClick={() => void run(() => bookingService.action(booking.id, "cash_received"), `Cash received: ${amount}. ${name} has been told.`)}><CheckCircle2 size={16} /> Cash received</Button>
    </div>
  </div>;
}

function SpaceRow({ listing, run, busy }: { listing: Listing; run: Run; busy: boolean }) {
  const switchable = listing.verification === "approved" && ["live", "paused"].includes(listing.status);
  const accepting = listing.status === "live" && !listing.availability.vacation;
  return <div className="space-row">
    <PhotoView photo={listing.photos[0]} alt="" className={accepting ? "" : "is-paused"} />
    <div className="space-info"><Link href={"/host/parking/" + listing.id}>{listing.title || "Untitled parking space"}</Link>
      <span><MapPin size={13} /> {listing.area || "Location pending"} · {listing.capacity} {listing.capacity === 1 ? "bay" : "bays"} · {money(listing.hourlyPaise)}/hr</span></div>
    {switchable && !listing.availability.vacation ? <label className="space-switch"><span>{accepting ? "Accepting bookings" : "Paused"}</span>
      <Toggle title={"Accept bookings for " + listing.title} checked={accepting} disabled={busy} change={checked => void run(
        () => parkingService.status(listing.id, checked ? "live" : "paused"), checked ? "Accepting bookings again." : "Paused. Confirmed bookings still go ahead.",
      )} /></label>
      : <div className="space-switch"><ListingBadge listing={listing} />{listing.availability.vacation && <Link className="text-link" href={"/host/parking/" + listing.id + "/availability"}>Turn off</Link>}</div>}
  </div>;
}
