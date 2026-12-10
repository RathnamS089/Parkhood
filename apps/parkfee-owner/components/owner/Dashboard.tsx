"use client";

import Link from "next/link";
import { ArrowDownRight, ArrowRight, ArrowUpRight, CalendarDays, CarFront, ChartNoAxesCombined, ChevronDown, CircleParking, Clock3, IndianRupee, MapPin, Plus, Settings2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import {
  atLocal, chartDays, dateOffset, entriesBetween, displayPlate, formatDate, formatTime, localDate,
  money, monthOffset, overlaps, totalNet, type Listing, type Workspace,
} from "../../lib/owner/domain";
import { parkingService } from "../../lib/owner/services";
import { Avatar, BookingBadge, ButtonLink, DateStamp, EmptyState, ListingBadge, PageTitle, PhotoView, RevenueChart, SectionTitle, Toggle, VehicleLine } from "./ui";

export type Run = (action: () => Promise<unknown>, message?: string) => Promise<boolean>;

function Metric({ icon, tone, label, value, note, href }: { icon: ReactNode; tone?: string; label: string; value: ReactNode; note: ReactNode; href: string }) {
  return <Link className="card metric" href={href}>
    <span className={"icon-tile " + (tone ?? "")}>{icon}</span><ArrowUpRight className="metric-arrow" size={15} />
    <span className="metric-label">{label}</span><strong className="metric-value">{value}</strong><span className="metric-note">{note}</span>
  </Link>;
}

export function Dashboard({ data, run, busy }: { data: Workspace; run: Run; busy: boolean }) {
  const [filter, setFilter] = useState("all");
  const [range, setRange] = useState("month");
  const listings = data.listings.filter(listing => listing.status !== "archived");
  const selected = listings.find(item => item.id === filter);
  const spaces = selected ? [selected] : listings;
  const featured = selected ?? listings[0];
  const visible = new Set(spaces.map(item => item.id));
  const bookings = data.bookings.filter(item => visible.has(item.listingId));
  const entries = data.entries.filter(item => visible.has(item.listingId));
  const [now] = useState(() => Date.now());
  const day = localDate(now);
  const month = monthOffset(day, 0);
  const priorMonth = monthOffset(day, -1);
  const lastMonth = totalNet(entriesBetween(entries, priorMonth, dateOffset(month, -1)));
  const periodTotal = totalNet(entriesBetween(entries, month, day));
  const priorComparable = dateOffset(priorMonth, Math.min(Number(day.slice(8)) - 1, Number(dateOffset(month, -1).slice(8)) - 1));
  const previousToDate = totalNet(entriesBetween(entries, priorMonth, priorComparable));
  const change = previousToDate > 0 ? Math.round((periodTotal - previousToDate) / previousToDate * 100) : null;
  const occupied = bookings.filter(item => item.status === "active");
  const today = bookings.filter(item => !["cancelled", "expired", "no_show"].includes(item.status) &&
    overlaps(item.startsAt, item.endsAt, atLocal(day), atLocal(dateOffset(day, 1))));
  const next = bookings.filter(item => item.status === "confirmed" && Date.parse(item.startsAt) >= now)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
  const pending = bookings.filter(item => item.status === "pending_approval").length;
  const bays = spaces.reduce((sum, item) => sum + item.capacity, 0);
  const live = spaces.filter(item => item.status === "live" && !item.availability.vacation);
  const chartFrom = range === "week" ? dateOffset(day, -6) : range === "prior" ? priorMonth : month;
  const chartTo = range === "prior" ? dateOffset(month, -1) : day;
  const chartValue = range === "month" ? periodTotal : range === "prior" ? lastMonth : totalNet(entriesBetween(entries, chartFrom, chartTo));
  const greeting = data.owner.name.trim().split(/\s+/)[0] || "there";

  return <>
    <PageTitle title="Your Parking" subtitle="Keep track of your spaces, bookings and earnings.">
      <DateStamp date={atLocal(day)} /><ButtonLink href="/parking/new"><Plus size={17} /> Add parking</ButtonLink>
    </PageTitle>
    <section className="welcome-banner" aria-label="Owner dashboard overview">
      <div className="welcome-photo" />
      <div className="welcome-content">
        <div className="welcome-kicker"><span /> OWNER DASHBOARD</div>
        <h2>Welcome back, {greeting}.</h2>
        <p>{live.length ? `You have ${live.length} ${live.length === 1 ? "listing" : "listings"} accepting bookings.` : "Get your parking space ready to accept bookings."}</p>
        <Link href="/schedule" className="welcome-link">View schedule <ArrowRight size={15} /></Link>
      </div>
      {live.length > 0 && <span className="welcome-live"><span /> Accepting bookings</span>}
    </section>
    <div className="overview-head">
      <div><h2>Overview</h2><p>How your parking is doing today</p></div>
      <label className="parking-selector"><CircleParking size={17} /><select aria-label="Parking space selector" value={filter} onChange={event => setFilter(event.target.value)}>
        <option value="all">All parking spaces</option>{listings.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select><ChevronDown size={14} /></label>
    </div>
    <div className="metrics-grid">
      <Metric icon={<CircleParking size={20} />} label="Total spaces" value={bays} note={`Across ${spaces.length} ${spaces.length === 1 ? "listing" : "listings"}`} href="/parking" />
      <Metric icon={<CarFront size={20} />} tone="tile-blue" label="Currently occupied" value={<>{occupied.length}<small> / {bays}</small></>} note={occupied.length ? "Vehicles parked now" : "No vehicles parked"} href="/schedule?tab=Active" />
      <Metric icon={<CalendarDays size={19} />} tone="tile-amber" label="Today's bookings" value={today.length} note={pending ? pending + " awaiting approval" : "All bookings up to date"} href="/schedule?view=Today" />
      <Metric icon={<IndianRupee size={18} />} label="Monthly earnings" value={money(periodTotal)} note={change === null ? "Net earnings this month" :
        <span className={change >= 0 ? "positive" : "negative"}>{change >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />} {change > 0 ? "+" : ""}{change}% <span>vs last month to date</span></span>} href="/revenue" />
    </div>
    <div className="dashboard-grid">
      <section className="card revenue-card">
        <SectionTitle title="Revenue overview" subtitle="Net earnings from your parking spaces">
          <select className="compact-select" aria-label="Revenue period" value={range} onChange={event => setRange(event.target.value)}>
            <option value="month">This month</option><option value="week">Last 7 days</option><option value="prior">Last month</option>
          </select>
        </SectionTitle>
        <div className="chart-total"><strong>{money(chartValue)}</strong><span><i /> Net earnings</span></div>
        <RevenueChart data={chartDays(entries, chartFrom, chartTo)} height={205} />
        <Link className="card-footer-link" href="/revenue">View revenue <ArrowRight size={16} /></Link>
      </section>
      <section className="card next-card">
        <SectionTitle title="Next booking" subtitle="The next driver due to arrive"><span className="icon-tile tile-plain"><Clock3 size={19} /></span></SectionTitle>
        {next ? <div className="next-details">
            <div className="next-person"><Avatar size={44} initials={next.customer.initials} src={next.customer.avatar} /><div><strong>{next.customer.name}</strong><span>{next.reference}</span></div><BookingBadge status={next.status} /></div>
            <div className="next-lines">
              <VehicleLine booking={next} />
              <span><CalendarDays size={15} /> {localDate(next.startsAt) === day ? "Today" : formatDate(next.startsAt)} · {formatTime(next.startsAt)} – {formatTime(next.endsAt)}</span>
              <span><MapPin size={15} /> {listings.find(item => item.id === next.listingId)?.title} · Bay {next.bay}</span>
            </div>
          </div> : <EmptyState title="No upcoming bookings" icon={<CalendarDays size={20} />}><Link className="text-link" href="/schedule">Open schedule <ArrowRight size={15} /></Link></EmptyState>}
        {occupied.length > 0 && <div className="parked-now"><span><CarFront size={15} /> Parked now</span>
          {occupied.map(booking => <Link href={"/bookings/" + booking.id} key={booking.id}>{booking.vehicle.model} <small>· {displayPlate(booking.vehicle.plate_masked)}</small></Link>)}</div>}
        {next && <Link className="card-footer-link" href={"/bookings/" + next.id}>View booking <ArrowRight size={16} /></Link>}
      </section>
    </div>
    <div className="dashboard-grid dashboard-lower">
      <section className="card availability-summary">
        <SectionTitle title="Parking availability" href="/parking" linkLabel="My parking" />
        {featured ? <AvailabilitySummary listing={featured} busy={busy} run={run} /> :
          <EmptyState title="Add your first space" icon={<CircleParking size={20} />}><Link className="text-link" href="/parking/new">Add parking <ArrowRight size={15} /></Link></EmptyState>}
      </section>
      <section className="card shortcuts">
        <h2>Quick access</h2>
        <Link href="/schedule"><span className="icon-tile tile-blue"><CalendarDays size={18} /></span><span><strong>Schedule</strong><small>Bookings and arrivals</small></span><ArrowUpRight size={15} /></Link>
        <Link href="/revenue"><span className="icon-tile"><ChartNoAxesCombined size={18} /></span><span><strong>Revenue</strong><small>Earnings and transactions</small></span><ArrowUpRight size={15} /></Link>
      </section>
    </div>
  </>;
}

function AvailabilitySummary({ listing, run, busy }: { listing: Listing; run: Run; busy: boolean }) {
  const eligible = listing.verification === "approved" && ["live", "paused"].includes(listing.status);
  return <div className="featured-space">
    <PhotoView photo={listing.photos[0]} alt={listing.title} />
    <div className="featured-info"><Link href={"/parking/" + listing.id}>{listing.title}</Link><span><MapPin size={13} /> {listing.area}</span>
      <Link className="text-link" href={"/parking/" + listing.id + "/availability"}><Settings2 size={14} /> Availability settings</Link></div>
    <div className="featured-controls"><ListingBadge listing={listing} />
      {eligible && <div><span>Accept bookings</span><Toggle title={"Accept bookings for " + listing.title} checked={listing.status === "live" && !listing.availability.vacation} disabled={busy || listing.availability.vacation} change={checked => void run(
        () => parkingService.status(listing.id, checked ? "live" : "paused"), checked ? "Parking is available." : "Parking paused. Existing bookings are still confirmed.",
      )} /></div>}
    </div>
  </div>;
}
