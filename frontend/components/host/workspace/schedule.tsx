"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, Banknote, CalendarDays, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Clock3, KeyRound, MapPin, MessageSquare, Phone, ScanLine, ShieldCheck, Smartphone, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  atLocal, cancellationReasons, canAct, cashLabels, checkInWindow, collectNow, dateLabel, dateOffset, durationLabel, elapsedMinutes, formatDate, formatTime,
  localDate, money, monthOffset, overlaps, weekStart, weekdays, type Booking, type BookingAction, type Workspace,
} from "@shared/owner/domain";
import { readCheckInQr } from "@shared/owner/check-in";
import { demoOtp } from "@/host/mock/demo";
import { bookingService, isMock, ownerService } from "@/host/services";
import type { Run } from "./dashboard";
import { Avatar, Badge, BookingBadge, BookingRow, Button, ButtonLink, EmptyState, Field, IconButton, InlineMessage, PageTitle, SectionTitle, VehicleLine } from "./ui";

const views = ["Day", "Week", "Month", "List"] as const;
const tabs = ["Upcoming", "Active", "Completed", "Cancelled"] as const;
const statuses: Record<(typeof tabs)[number], Booking["status"][]> = {
  Upcoming: ["pending_approval", "confirmed"], Active: ["active", "disputed"],
  Completed: ["completed"], Cancelled: ["cancelled", "expired", "no_show"],
};

function matchesDay(booking: Booking, day: string) {
  return overlaps(booking.startsAt, booking.endsAt, atLocal(day), atLocal(dateOffset(day, 1)));
}

export function Schedule({ data }: { data: Workspace }) {
  const params = useSearchParams();
  const [view, setView] = useState<(typeof views)[number]>(() => views.find(item => item === params.get("view")) ?? (params.get("view") === "Today" ? "Day" : "Week"));
  const [tab, setTab] = useState<(typeof tabs)[number]>(() => tabs.find(item => item === params.get("tab")) ?? "Upcoming");
  const today = localDate();
  const [date, setDate] = useState(today);
  const [focus, setFocus] = useState<string>();
  const [listing, setListing] = useState("");
  const first = view === "Week" ? weekStart(date) : view === "Month" ? monthOffset(date, 0) : date;
  const last = view === "Week" ? dateOffset(first, 6) : view === "Month" ? dateOffset(monthOffset(date, 1), -1) : date;
  const all = data.bookings.filter(booking => !listing || booking.listingId === listing);
  const monthStart = weekStart(first);
  const monthCount = (Date.parse(dateOffset(weekStart(last), 7)) - Date.parse(monthStart)) / 86_400_000;
  const dayCells = view === "Week" ? Array.from({ length: 7 }, (_, index) => dateOffset(first, index))
    : view === "Month" ? Array.from({ length: monthCount }, (_, index) => dateOffset(monthStart, index)) : [];
  const timeFiltered = all.filter(booking => {
    if (view === "List" && !focus) return true;
    if (focus) return matchesDay(booking, focus);
    return overlaps(booking.startsAt, booking.endsAt, atLocal(first), atLocal(dateOffset(last, 1)));
  });
  const filtered = timeFiltered.filter(booking => statuses[tab].includes(booking.status)).sort((a, b) =>
    tab === "Upcoming" || tab === "Active" ? a.startsAt.localeCompare(b.startsAt) : b.startsAt.localeCompare(a.startsAt));
  const intervalLabel = view === "Month" ? dateLabel(first, { month: "long", year: "numeric" })
    : view === "Week" ? dateLabel(first) + " – " + dateLabel(last, { day: "numeric", month: "short", year: "numeric" })
      : dateLabel(date, { weekday: "long", day: "numeric", month: "short" });

  function shift(direction: number) {
    setFocus(undefined);
    setDate(view === "Month" ? monthOffset(date, direction) : dateOffset(date, direction * (view === "Week" ? 7 : 1)));
  }
  return <>
    <PageTitle title="Schedule">
      <label className="parking-selector"><MapPin size={16} /><select aria-label="Filter schedule by parking" value={listing} onChange={event => setListing(event.target.value)}>
        <option value="">All parking spaces</option>{data.listings.map(item => <option key={item.id} value={item.id}>{item.title || "Untitled space"}</option>)}
      </select><ChevronDown size={14} /></label>
    </PageTitle>
    <div className="segmented schedule-views" aria-label="Schedule view">{views.map(item => <button key={item} className={view === item ? "selected" : ""} aria-pressed={view === item} onClick={() => { setView(item); setFocus(undefined); if (item === "Day") setDate(today); }}>{item}</button>)}</div>
    {view !== "List" && <section className="card calendar-card">
      <div className="calendar-header"><div><CalendarDays size={19} /><h2>{intervalLabel}</h2></div>
        <div><IconButton label="Previous period" onClick={() => shift(-1)}><ChevronLeft size={18} /></IconButton>
          <Button variant="secondary" onClick={() => { setDate(today); setFocus(undefined); }}>Today</Button>
          <IconButton label="Next period" onClick={() => shift(1)}><ChevronRight size={18} /></IconButton></div></div>
      {dayCells.length > 0 && <div className={"calendar-grid calendar-" + view.toLowerCase()}>
        {weekdays.map(day => <span className="weekday-label" key={day}>{day}</span>)}
        {dayCells.map(cell => {
          const events = all.filter(booking => matchesDay(booking, cell));
          return <button className={"calendar-day " + (cell === today ? "is-today " : "") + (cell === focus ? "is-focused " : "") + (cell < first || cell > last ? "is-outside" : "")}
            aria-label={dateLabel(cell, { day: "numeric", month: "long" }) + ", " + events.length + " bookings"} aria-pressed={cell === focus}
            onClick={() => setFocus(cell === focus ? undefined : cell)} key={cell}>
            <strong>{Number(cell.slice(8))}</strong>{events.slice(0, view === "Week" ? 2 : 1).map(booking => <span className={"calendar-event event-" + booking.status} key={booking.id}>{formatTime(booking.startsAt)} {booking.customer.name.split(" ")[0]}</span>)}
            {events.length > (view === "Week" ? 2 : 1) && <small>+{events.length - (view === "Week" ? 2 : 1)} more</small>}
          </button>;
        })}
      </div>}
      {dayCells.length > 0 && <CalendarLegend bookings={all.filter(booking => dayCells.some(cell => matchesDay(booking, cell)))} />}
      {view === "Day" && <div className="today-summary">{timeFiltered.length ? timeFiltered.map(booking => <Link key={booking.id} href={"/host/bookings/" + booking.id}>
        <span><Clock3 size={15} /> {formatTime(booking.startsAt)} – {formatTime(booking.endsAt)}</span><strong>{booking.customer.name}</strong><BookingBadge status={booking.status} />
      </Link>) : <EmptyState title="No bookings for this day" />}</div>}
      {focus && <div className="calendar-focus">Showing {dateLabel(focus)} <button type="button" className="text-link" onClick={() => setFocus(undefined)}><X size={14} /> Clear date</button></div>}
    </section>}
    <section className="card schedule-card">
      <SectionTitle title="Bookings" subtitle="All times IST" />
      <div className="tabs" role="group" aria-label="Booking status">{tabs.map(item => <button key={item} aria-pressed={tab === item} className={tab === item ? "selected" : ""} onClick={() => setTab(item)}>
        {item}<span>{timeFiltered.filter(booking => statuses[item].includes(booking.status)).length}</span>
      </button>)}</div>
      {filtered.length > 0 ? <div className={view === "List" ? "timeline" : "booking-list"}>{filtered.map((booking, index) => {
        const name = data.listings.find(item => item.id === booking.listingId)?.title;
        return <div key={booking.id}>{view === "List" && (index === 0 || localDate(booking.startsAt) !== localDate(filtered[index - 1].startsAt)) &&
          <h3 className="timeline-date">{formatDate(booking.startsAt, { weekday: "long", day: "numeric", month: "long" })}</h3>}
          <BookingRow booking={booking} location={name} /></div>;
      })}</div> : <EmptyState title={"No " + tab.toLowerCase() + " bookings"} icon={<CalendarDays size={21} />}>Bookings in this category and date range will appear here.</EmptyState>}
    </section>
  </>;
}

const legend: { label: string; className: string; statuses: Booking["status"][] }[] = [
  { label: "Confirmed", className: "event-confirmed", statuses: ["confirmed"] },
  { label: "Parked", className: "event-active", statuses: ["active", "disputed"] },
  { label: "Needs you or the driver", className: "event-pending_approval", statuses: ["pending_approval"] },
  { label: "Completed", className: "event-completed", statuses: ["completed"] },
  { label: "Cancelled or no-show", className: "event-cancelled", statuses: ["cancelled", "expired", "no_show"] },
];

function CalendarLegend({ bookings }: { bookings: Booking[] }) {
  const shown = legend.filter(item => bookings.some(booking => item.statuses.includes(booking.status)));
  if (!shown.length) return null;
  return <ul className="calendar-legend" aria-label="Calendar key">{shown.map(item => <li key={item.label}><span className={"calendar-event " + item.className} aria-hidden="true" />{item.label}</li>)}</ul>;
}

function useCheckInClock(booking: Booking) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (booking.status !== "confirmed") return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [booking.status]);
  return now;
}

function CheckInNotice({ booking, now }: { booking: Booking; now: number }) {
  const { opensAt } = checkInWindow(booking);
  const label = booking.status === "confirmed" && now < opensAt
    ? `Check-in opens ${formatDate(opensAt)} at ${formatTime(opensAt)} IST, 30 minutes before arrival.`
    : booking.status === "confirmed"
      ? "The check-in window has closed."
      : "This booking is currently unavailable for check-in.";
  return <InlineMessage>{label}</InlineMessage>;
}

export function BookingDetails({ booking, data, run, busy }: { booking: Booking; data: Workspace; run: Run; busy: boolean }) {
  const [action, setAction] = useState<BookingAction>();
  const [issue, setIssue] = useState(false);
  const [contact, setContact] = useState(false);
  const [message, setMessage] = useState("");
  const status = booking.status;
  const now = useCheckInClock(booking);
  const listing = data.listings.find(item => item.id === booking.listingId);
  const notes = (data.link?.notes ?? []).filter(note => note.bookingId === booking.id);
  const path = "/host/bookings/" + booking.id;
  const actions: { name: BookingAction; label: string; success: string; confirm?: string }[] = [
    { name: "approve", label: "Accept booking", success: `Booking accepted. ${first(booking)} pays you ${money(booking.cash.amountPaise)} in cash on arrival.` },
    { name: "reject", label: "Decline booking", success: "Request declined. The driver has been told.", confirm: "Decline this booking request? Nothing has been paid, so nothing is refunded." },
    { name: "depart", label: "Confirm departure", success: "Vehicle departure confirmed.", confirm: "Confirm the vehicle has left the property?" },
  ];
  return <>
    <PageTitle title="Booking details" subtitle={booking.reference} back={{ href: "/host/schedule", label: "Schedule" }}>
      {booking.linked && <Badge tone="blue"><Smartphone size={13} /> Booked by a driver</Badge>}<BookingBadge status={status} />
    </PageTitle>
    <div className="detail-grid">
      <section className="card detail-card">
        <div className="booking-profile"><Avatar size={58} initials={booking.customer.initials} src={booking.customer.avatar} /><div><h2>{booking.customer.name}</h2><VehicleLine booking={booking} /></div></div>
        <dl className="definition-grid">
          <div><dt>Parking space</dt><dd>{listing ? <Link className="text-link" href={"/host/parking/" + listing.id}>{listing.title}</Link> : "Parking listing"}</dd></div><div><dt>Bay</dt><dd>Bay {booking.bay} · {booking.vehicle.type}</dd></div>
          <div><dt>Arrives</dt><dd>{formatDate(booking.startsAt, { weekday: "short", day: "numeric", month: "short" })} · {formatTime(booking.startsAt)}</dd></div>
          <div><dt>Leaves</dt><dd>{formatDate(booking.endsAt, { weekday: "short", day: "numeric", month: "short" })} · {formatTime(booking.endsAt)}</dd></div>
          <div><dt>Duration</dt><dd>{durationLabel(elapsedMinutes(booking.startsAt, booking.endsAt))}</dd></div>
          <div><dt>Cash</dt><dd>{cashLabels[booking.cash.status]}{booking.cash.receivedAt ? " · " + formatTime(booking.cash.receivedAt) : ""}</dd></div><div><dt>Cash to collect</dt><dd>{money(booking.cash.amountPaise)}</dd></div>
          {booking.checkedInAt && <div><dt>Checked in</dt><dd>{formatTime(booking.checkedInAt)}</dd></div>}
          {booking.checkedOutAt && <div><dt>Checked out</dt><dd>{formatTime(booking.checkedOutAt)}</dd></div>}
        </dl>
        {booking.review && <div className="link-review"><strong>{booking.customer.name.split(" ")[0]}&rsquo;s review</strong>
          <span className="stars" aria-label={booking.review.parkingRating + " out of 5 stars"}>{"★".repeat(booking.review.parkingRating)}{"☆".repeat(5 - booking.review.parkingRating)}</span>
          {booking.review.comment && <p className="body-copy">{booking.review.comment}</p>}</div>}
        {notes.length > 0 && <><SectionTitle title="From the driver" /><ul className="link-notes">{notes.map(note => <li key={note.id}>
          <strong>{note.kind === "issue" ? "Issue reported" + (note.category ? " · " + note.category.replace(/_/g, " ") : "") : "Message"}</strong>
          <span>{note.text}</span><small>{formatDate(note.at)} · {formatTime(note.at)}</small></li>)}</ul></>}
        {status === "pending_approval" && booking.answerBy && <InlineMessage>Accept or decline by {formatTime(booking.answerBy)} IST, or the request expires. If you accept, {first(booking)} pays you {money(booking.cash.amountPaise)} in cash on arrival.</InlineMessage>}
        {booking.cancellation && <InlineMessage>Cancellation reason · {booking.cancellation.reason}{booking.cancellation.details ? " · " + booking.cancellation.details : ""}</InlineMessage>}
        {booking.extension && canAct(booking, "approve_extension") && <div className="suggestion-box"><h3>Extension request</h3>
          <p>{booking.customer.name} requested to stay until {formatDate(booking.extension.endsAt)} at {formatTime(booking.extension.endsAt)}.</p>
          <div className="button-row"><Button disabled={busy} onClick={() => void run(() => bookingService.action(booking.id, "approve_extension"), "Extension approved.")}>Approve extension</Button>
            <Button disabled={busy} variant="secondary" onClick={() => void run(() => bookingService.action(booking.id, "reject_extension"), "Extension declined.")}>Decline extension</Button></div>
        </div>}
      </section>
      <aside className="card detail-card action-card">
        <CashPanel booking={booking} run={run} busy={busy} />
        <SectionTitle title="Booking actions" />
        {actions.filter(item => canAct(booking, item.name)).map(item => action === item.name ?
          <div key={item.name} className="suggestion-box"><p>{item.confirm}</p><div className="button-row">
            <Button disabled={busy} onClick={async () => { if (await run(() => bookingService.action(booking.id, item.name), item.success)) setAction(undefined); }}>Confirm</Button>
            <Button variant="ghost" onClick={() => setAction(undefined)}>Back</Button></div></div>
          : <Button key={item.name} disabled={busy} variant={item.name === "reject" ? "secondary" : "primary"} onClick={() =>
            item.confirm ? setAction(item.name) : void run(() => bookingService.action(booking.id, item.name), item.success)}>{item.label}</Button>)}
        {canAct(booking, "check_in", now)
          ? <ButtonLink href={path + "/check-in"}><KeyRound size={17} /> Check in {booking.customer.name.split(" ")[0]}</ButtonLink>
          : status === "confirmed" && <CheckInNotice booking={booking} now={now} />}
        {booking.customer.phone && (isMock ? <>
          <Button variant="secondary" aria-expanded={contact} onClick={() => setContact(!contact)}><Phone size={16} /> Contact customer</Button>
          {contact && <InlineMessage>Demo customer phone · {booking.customer.phone}</InlineMessage>}
        </> : <Button asChild variant="secondary"><a href={"tel:" + booking.customer.phone}><Phone size={16} /> Contact customer</a></Button>)}
        <Button variant="secondary" onClick={() => setIssue(!issue)}><MessageSquare size={16} /> Report an issue</Button>
        {issue && <form className="issue-form" onSubmit={async event => {
          event.preventDefault();
          if (await run(() => ownerService.support(message, booking.id), isMock ? "Issue saved in this demo." : "Issue reported.")) { setMessage(""); setIssue(false); }
        }}><Field label="Describe the issue"><textarea rows={3} required minLength={8} maxLength={1000} value={message} onChange={event => setMessage(event.target.value)} /></Field><Button disabled={busy} type="submit">Submit issue</Button></form>}
        {canAct(booking, "cancel") && <ButtonLink href={path + "/cancel"} className="danger-text" variant="ghost">Cancel booking</ButtonLink>}
      </aside>
    </div>
  </>;
}

const first = (booking: Booking) => booking.customer.name.split(" ")[0];

/**
 * Cash on arrival (docs/cash-payments.md): once the driver checks in, the
 * owner collects the cash and marks it received, or reports it wasn't paid,
 * which ParkFee support follows up.
 */
function CashPanel({ booking, run, busy }: { booking: Booking; run: Run; busy: boolean }) {
  const [reporting, setReporting] = useState(false);
  const amount = money(booking.cash.amountPaise);
  const name = first(booking);
  if (booking.cash.status === "received") {
    return <div className="cash-panel cash-panel-done" data-testid="cash-panel"><CheckCircle2 size={20} />
      <div><strong>Cash received · {amount}</strong><span>{booking.cash.receivedAt ? "Marked " + formatDate(booking.cash.receivedAt) + " at " + formatTime(booking.cash.receivedAt) : "Marked received"}. {name} can see it.</span></div></div>;
  }
  if (booking.cash.status === "not_received") {
    return <div className="cash-panel cash-panel-problem" data-testid="cash-panel"><AlertTriangle size={20} />
      <div><strong>Reported not received · {amount}</strong><span>ParkFee support will follow up with {name}. If the cash turns up, mark it received.</span>
        {canAct(booking, "cash_received") && <Button disabled={busy} variant="secondary" onClick={() => void run(() => bookingService.action(booking.id, "cash_received"), "Marked as received.")}>Cash received after all</Button>}</div></div>;
  }
  if (!collectNow(booking)) {
    if (booking.status !== "confirmed" && booking.status !== "pending_approval") return null;
    return <div className="cash-panel" data-testid="cash-panel"><Banknote size={20} />
      <div><strong>{amount} in cash on arrival</strong><span>{name} pays you when they arrive. You&rsquo;ll get a notification to collect it.</span></div></div>;
  }
  return <div className="cash-panel cash-panel-due" data-testid="cash-panel"><Banknote size={20} />
    <div><strong>{name} has arrived. Collect {amount} in cash</strong>
      <span>{booking.checkedInAt ? "Checked in at " + formatTime(booking.checkedInAt) + ". " : ""}Mark it received once you have the cash, so {name} sees it&rsquo;s settled.</span>
      {reporting ? <div className="suggestion-box"><p>Report that {name} didn&rsquo;t pay? ParkFee support follows up with them.</p><div className="button-row">
        <Button disabled={busy} variant="danger" onClick={async () => { if (await run(() => bookingService.action(booking.id, "cash_not_received"), "Reported. ParkFee support will follow up.")) setReporting(false); }}>Report not received</Button>
        <Button variant="ghost" onClick={() => setReporting(false)}>Back</Button></div></div>
        : <div className="button-row">
          <Button disabled={busy} onClick={() => void run(() => bookingService.action(booking.id, "cash_received"), `Cash received: ${amount}. ${name} has been told.`)}><CheckCircle2 size={17} /> Cash received</Button>
          <Button disabled={busy} variant="secondary" onClick={() => setReporting(true)}>Not received</Button></div>}
    </div></div>;
}

type Scanner = { detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]> };
type ScannerConstructor = new (options: { formats: string[] }) => Scanner;

export function CheckIn({ booking, run, busy }: { booking: Booking; run: Run; busy: boolean }) {
  const [otp, setOtp] = useState("");
  const [qrPayload, setQrPayload] = useState<string>();
  const now = useCheckInClock(booking);
  const eligible = canAct(booking, "check_in", now);
  const [scanning, setScanning] = useState(false);
  const [scannerError, setScannerError] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const router = useRouter();
  const path = "/host/bookings/" + booking.id;

  useEffect(() => {
    if (!scanning || !eligible) return;
    const Detector = (window as Window & { BarcodeDetector?: ScannerConstructor }).BarcodeDetector;
    if (!Detector || !navigator.mediaDevices) return;
    let alive = true;
    let stream: MediaStream | undefined;
    let timer: number | undefined;
    const element = video.current;
    async function start() {
      try {
        const scanner = new Detector!({ formats: ["qr_code"] });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        if (!alive || !element) { stream.getTracks().forEach(track => track.stop()); return; }
        element.srcObject = stream;
        await element.play();
        async function tick() {
          if (!alive || !element) return;
          try {
            const codes = await scanner.detect(element);
            if (!alive) return;
            for (const code of codes) {
              const payload = readCheckInQr(code.rawValue, booking, isMock);
              if (payload) {
                setQrPayload(payload);
                setScanning(false);
                return;
              }
            }
            if (codes.length) setScannerError("This QR code does not match the booking format. Try the driver’s check-in QR or enter the OTP.");
            timer = window.setTimeout(() => void tick(), 200);
          } catch { if (alive) { setScannerError("The camera could not read the code. Enter the OTP instead."); setScanning(false); } }
        }
        void tick();
      } catch { if (alive) { setScannerError("The camera could not start. Enter the OTP instead."); setScanning(false); } }
    }
    void start();
    return () => { alive = false; if (timer !== undefined) window.clearTimeout(timer); stream?.getTracks().forEach(track => track.stop()); };
  }, [scanning, eligible, booking]);

  return <>
    <PageTitle title="Verify check-in" subtitle={booking.reference} back={{ href: path, label: "Booking details" }} />
    <form className="card form-card narrow-card" onSubmit={async event => {
      event.preventDefault();
      const credential = qrPayload
        ? { method: "qr" as const, qr_payload: qrPayload }
        : { method: "otp" as const, otp };
      if (await run(() => bookingService.action(booking.id, "check_in", { credential }), `Arrival confirmed. Collect ${money(booking.cash.amountPaise)} in cash from ${first(booking)}.`)) router.push(path);
    }}>
      <SectionTitle title="Confirm the vehicle’s arrival" />
      <div className="booking-profile"><Avatar initials={booking.customer.initials} src={booking.customer.avatar} size={44} /><div><strong>{booking.customer.name}</strong><VehicleLine booking={booking} /></div><BookingBadge status={booking.status} /></div>
      {eligible ? <>
        {qrPayload ? <InlineMessage>QR scanned. Confirm arrival to verify the credential.</InlineMessage> : <>
          <Field label="Customer’s six-digit OTP" help="Ask the driver for the check-in code in their booking."><input className="otp-input" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required value={otp} maxLength={6} onChange={event => setOtp(event.target.value.replace(/\D/g, ""))} /></Field>
          {isMock && (booking.linked
            ? <InlineMessage>Ask {booking.customer.name.split(" ")[0]} for the six-digit code on their booking, or scan their QR.</InlineMessage>
            : <InlineMessage>Demo check-in code · {demoOtp}</InlineMessage>)}
        </>}
        {booking.cash.status === "due" && <InlineMessage><Banknote size={17} /> Once {first(booking)} is in, collect {money(booking.cash.amountPaise)} in cash and mark it received.</InlineMessage>}
        {!qrPayload && scannerError && <InlineMessage type="error">{scannerError}</InlineMessage>}
        {scanning && <video className="qr-video" ref={video} muted playsInline />}
        <div className="button-row">
          <Button type="submit" disabled={busy || (!qrPayload && otp.length !== 6)}><ShieldCheck size={17} /> Verify and confirm arrival</Button>
          {qrPayload ? <Button variant="secondary" onClick={() => { setQrPayload(undefined); setScannerError(""); }}>Use OTP instead</Button>
            : <Button variant="secondary" onClick={() => {
              if (scanning) { setScanning(false); return; }
              if (!("BarcodeDetector" in window) || !navigator.mediaDevices) { setScannerError("QR scanning is unavailable in this browser. Enter the OTP above."); return; }
              setScannerError(""); setScanning(true);
            }}><ScanLine size={17} /> {scanning ? "Close camera" : "Scan QR"}</Button>}
        </div>
      </> : <CheckInNotice booking={booking} now={now} />}
    </form>
  </>;
}

export function CancelBooking({ booking, run, busy }: { booking: Booking; run: Run; busy: boolean }) {
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const router = useRouter();
  const path = "/host/bookings/" + booking.id;
  return <>
    <PageTitle title="Cancel booking" subtitle={booking.reference} back={{ href: path, label: "Booking details" }} />
    <div className="detail-grid">
      <form className="card form-card" onSubmit={async event => {
        event.preventDefault();
        if (await run(() => bookingService.action(booking.id, "cancel", { reason, details }), "Booking cancelled.")) router.push(path);
      }}>
        <SectionTitle title="Why are you cancelling this booking?" />
        {canAct(booking, "cancel") ? <>
          <fieldset className="choice-field"><legend>Cancellation reason</legend><div className="choice-grid">
            {cancellationReasons.map(item => <label className="check-line choice-item" key={item}><input type="radio" name="reason" value={item} required checked={reason === item} onChange={() => setReason(item)} /> {item}</label>)}
          </div></fieldset>
          <Field label="Additional details (optional)"><textarea value={details} maxLength={1000} rows={4} onChange={event => setDetails(event.target.value)} /></Field>
          <InlineMessage type="warning"><AlertTriangle size={17} /> Host cancellations can affect your listing.</InlineMessage>
          <div className="button-row"><Button variant="danger" disabled={busy || !reason} type="submit">Confirm cancellation</Button><ButtonLink href={path} variant="secondary">Keep booking</ButtonLink></div>
        </> : <InlineMessage>This booking is no longer eligible for cancellation.</InlineMessage>}
      </form>
      <aside className="card detail-card action-card">
        <SectionTitle title="Booking summary" />
        <div className="booking-profile"><Avatar initials={booking.customer.initials} src={booking.customer.avatar} /><div><strong>{booking.customer.name}</strong><VehicleLine booking={booking} /></div></div>
        <dl className="definition-grid"><div><dt>Arrival</dt><dd>{formatDate(booking.startsAt)} · {formatTime(booking.startsAt)}</dd></div>
          <div><dt>Cash on arrival</dt><dd>{money(booking.cash.amountPaise)}</dd></div></dl>
        <InlineMessage>The driver pays in cash on arrival, so nothing has been paid and nothing is refunded. They are told your reason straight away.</InlineMessage>
      </aside>
    </div>
  </>;
}
