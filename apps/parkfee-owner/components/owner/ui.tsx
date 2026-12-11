"use client";

import Link from "next/link";
import { Slot } from "@radix-ui/react-slot";
import { cva } from "class-variance-authority";
import { ArrowLeft, ArrowRight, Camera, CarFront, ChevronRight, Inbox } from "lucide-react";
import { cloneElement, isValidElement, useEffect, useId, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  bookingLabels, displayPlate, formatDate, formatTime, listingLabels, money,
  type Booking, type Listing, type Photo, type Verification,
} from "../../lib/owner/domain";
import { photoService } from "../../lib/owner/services";

const buttonVariants = cva("owner-button", {
  variants: { variant: { primary: "button-primary", secondary: "button-secondary", ghost: "button-ghost", danger: "button-danger" } },
  defaultVariants: { variant: "primary" },
});
type Variant = "primary" | "secondary" | "ghost" | "danger";

export function Button({ asChild, variant, className, type = "button", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { asChild?: boolean; variant?: Variant }) {
  const Component = asChild ? Slot : "button";
  return <Component className={buttonVariants({ variant, className })} {...(asChild ? {} : { type })} {...props} />;
}

export function ButtonLink({ href, children, variant, className }: { href: string; children: ReactNode; variant?: Variant; className?: string }) {
  return <Button asChild variant={variant} className={className}><Link href={href}>{children}</Link></Button>;
}

export function IconButton({ children, label, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" className="icon-button" aria-label={label} title={label} {...props}>{children}</button>;
}

/** ParkFee mark shared with the driver app: a pin with a P on a folded map. */
export function BrandMark({ size = 34 }: { size?: number }) {
  return <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">
    <g stroke="#0b3d2c" strokeWidth="1.8" strokeLinejoin="round">
      <path d="M5 15.5 17 11.5v29L5 44.5z" fill="#e4f5ed" />
      <path d="M17 11.5 31 15.5v29l-14-4z" fill="#c6eadb" />
      <path d="M31 15.5 43 11.5v29L31 44.5z" fill="#e4f5ed" />
    </g>
    <path d="M24 43.5C20.6 38.7 11 30 11 19.6a13 13 0 0 1 26 0C37 30 27.4 38.7 24 43.5z" fill="#fff" />
    <path d="M24 41.2C20.9 36.8 12.8 29.1 12.8 19.6a11.2 11.2 0 0 1 22.4 0c0 9.5-8.1 17.2-11.2 21.6z" fill="#0f8f63" stroke="#0b3d2c" strokeWidth="1.6" strokeLinejoin="round" />
    <path d="M15.2 17.4a9 9 0 0 1 7-6.6c-3.6 1.6-5.6 4-6.2 7.4z" fill="#fff" opacity=".35" />
    <circle cx="24" cy="19.6" r="7.4" fill="#fff" />
    <path fillRule="evenodd" fill="#0b3d2c" d="M20.6 24.4V14.8h3.9c2.2 0 3.6 1.25 3.6 3.2s-1.4 3.2-3.6 3.2h-1.3v3.2zm2.6-5.3h1.1c.9 0 1.4-.4 1.4-1.1s-.5-1.1-1.4-1.1h-1.1z" />
  </svg>;
}

export function Brand({ href = "/dashboard" }: { href?: string }) {
  return <Link className="brand" href={href} aria-label="ParkFee owner dashboard">
    <span className="brand-mark"><BrandMark /></span><span>Park<span>Fee</span></span>
  </Link>;
}

export function PageTitle({ title, subtitle, children, back }: { title: string; subtitle?: ReactNode; children?: ReactNode; back?: { href: string; label: string } }) {
  return <>
    {back && <Link href={back.href} className="back-link"><ArrowLeft size={15} /> {back.label}</Link>}
    <header className="page-title"><div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>{children && <div className="page-actions">{children}</div>}</header>
  </>;
}

export function SectionTitle({ title, subtitle, href, linkLabel, children }: { title: string; subtitle?: string; href?: string; linkLabel?: string; children?: ReactNode }) {
  return <header className="section-title"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
    {href && <Link className="text-link" href={href}>{linkLabel ?? "View all"} <ArrowRight size={15} /></Link>}{children}</header>;
}

export function Badge({ tone = "neutral", dot = false, children }: { tone?: "green" | "amber" | "neutral" | "red" | "blue"; dot?: boolean; children: ReactNode }) {
  return <span className={"badge badge-" + tone}>{dot && <i aria-hidden="true" />}{children}</span>;
}
export function ListingBadge({ listing }: { listing: Listing }) {
  const away = listing.status === "live" && listing.availability.vacation;
  return <Badge tone={listing.status === "live" && !away ? "green" : listing.status === "pending" || listing.status === "paused" || away ? "amber" : "neutral"} dot>
    {away ? "Vacation mode" : listingLabels[listing.status]}
  </Badge>;
}
export function BookingBadge({ status }: { status: Booking["status"] }) {
  const tone = status === "active" || status === "completed" ? "green" : status === "confirmed" ? "blue"
    : ["pending_approval", "payment_pending", "disputed"].includes(status) ? "amber" : status === "cancelled" ? "red" : "neutral";
  return <Badge tone={tone} dot>{bookingLabels[status]}</Badge>;
}
export function VerificationBadge({ value }: { value: Verification }) {
  const labels = { unsubmitted: "Unverified", pending: "Verification pending", approved: "Verified", rejected: "Changes requested" };
  return <Badge tone={value === "approved" ? "green" : value === "pending" ? "amber" : value === "rejected" ? "red" : "neutral"}>{labels[value]}</Badge>;
}

export function Avatar({ initials, src, size = 36 }: { initials: string; src?: string; size?: number }) {
  return <span className="avatar" style={{ width: size, height: size }} aria-hidden="true">{src ? <img src={src} alt="" /> : initials}</span>;
}

export function PhotoView({ photo, alt, className = "" }: { photo?: Photo; alt: string; className?: string }) {
  const direct = photo && !photo.storagePath && !photo.url.startsWith("mock:") ? photo.url : "";
  const [picture, setPicture] = useState<{ id: string; src: string }>();
  useEffect(() => {
    if (!photo || direct) return;
    let alive = true;
    let url = "";
    void photoService.source(photo).then(src => {
      url = src;
      if (alive) setPicture({ id: photo.id, src });
      else if (src.startsWith("blob:")) URL.revokeObjectURL(src);
    }).catch(() => {});
    return () => { alive = false; if (url.startsWith("blob:")) URL.revokeObjectURL(url); };
  }, [photo, direct]);
  const src = direct || (picture && picture.id === photo?.id ? picture.src : "");
  return <div className={"photo-view " + className}>{src ? <img src={src} alt={alt} /> : <Camera size={24} aria-hidden="true" />}</div>;
}

export function EmptyState({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return <div className="empty-state"><span className="icon-tile">{icon ?? <Inbox size={20} />}</span><h3>{title}</h3>{children && <div>{children}</div>}</div>;
}

/**
 * A labelled control. Help and error text sit outside the label, so they describe the control
 * (aria-describedby) instead of becoming part of its name.
 */
export function Field({ label, help, error, noteId, children }: { label: string; help?: string; error?: string; noteId?: string; children: ReactNode }) {
  const generated = useId();
  const note = error ?? help;
  const id = noteId ?? generated;
  const control = note && isValidElement<{ "aria-describedby"?: string; "aria-invalid"?: boolean }>(children) && ["input", "select", "textarea"].includes(children.type as string)
    ? cloneElement(children, { "aria-describedby": id, "aria-invalid": error ? true : undefined }) : children;
  return <div className={"form-field" + (error ? " has-error" : "")}>
    <label className="form-field-control"><span>{label}</span>{control}</label>
    {note && <small id={id} className={error ? "field-error" : undefined}>{note}</small>}
  </div>;
}

export function Toggle({ title, checked, change, disabled }: { title: string; checked: boolean; disabled?: boolean; change: (checked: boolean) => void }) {
  return <button type="button" className="toggle" role="switch" aria-label={title} aria-checked={checked} disabled={disabled} onClick={() => change(!checked)}><span /></button>;
}

export function InlineMessage({ children, type = "info" }: { children: ReactNode; type?: "info" | "error" | "warning" }) {
  return <p className={"inline-message message-" + type} role={type === "error" ? "alert" : undefined}>{children}</p>;
}

export function EarningsChart({ data, height = 225 }: { data: { label: string; amount: number }[]; height?: number }) {
  if (!data.some(point => point.amount !== 0)) return <EmptyState title="No earnings in this period">Completed bookings with payment records will appear here.</EmptyState>;
  return <div className="chart" role="img" aria-label={"Earnings by day. " + data.map(item => item.label + " " + money(item.amount)).join(", ")} style={{ height }}>
    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
      <BarChart data={data} margin={{ left: -9, right: 4, top: 12, bottom: 0 }} barCategoryGap="24%">
        <CartesianGrid stroke="var(--border)" vertical={false} />
        <XAxis dataKey="label" axisLine={false} tickLine={false} tickMargin={10} minTickGap={14} interval="preserveStartEnd" tick={{ fill: "var(--muted)", fontSize: 12 }} />
        <YAxis width={62} axisLine={false} tickLine={false} tickMargin={7} allowDecimals={false} tickFormatter={value => money(value)} tick={{ fill: "var(--muted)", fontSize: 12 }} />
        <Tooltip cursor={{ fill: "var(--soft)" }} formatter={value => [money(Number(value)), "Earned"]} contentStyle={{ borderRadius: 12, background: "var(--card)", borderColor: "var(--border)", color: "var(--ink)", fontSize: 13 }} />
        <Bar dataKey="amount" fill="var(--chart-line)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  </div>;
}

export function BookingRow({ booking, location, short = false }: { booking: Booking; location?: string; short?: boolean }) {
  return <Link className={"booking-row " + (short ? "booking-row-short" : "")} href={"/bookings/" + booking.id}>
    <Avatar initials={booking.customer.initials} src={booking.customer.avatar} />
    <div className="booking-person"><strong>{booking.customer.name}</strong><span>{booking.vehicle.type} · {booking.vehicle.model} · {displayPlate(booking.vehicle.plate_masked)}</span>
      {!short && location && <small>{location} · Bay {booking.bay}</small>}</div>
    {!short && <div className="booking-time"><strong>{formatDate(booking.startsAt)}</strong><span>{formatTime(booking.startsAt)} – {formatTime(booking.endsAt)}</span></div>}
    <BookingBadge status={booking.status} />{!short && <strong className="booking-price">{money(booking.expectedPaise)}</strong>}<ChevronRight size={16} className="row-arrow" />
  </Link>;
}

export function Skeleton() {
  return <div className="skeleton-wrap" aria-busy="true" aria-label="Loading owner workspace">
    <div className="skeleton skeleton-text" />
    <div className="stat-strip">{[1, 2, 3].map(i => <div key={i} className="skeleton skeleton-stat" />)}</div>
    <div className="skeleton skeleton-hero" />
  </div>;
}

export function DateStamp({ date }: { date: string }) {
  return <span className="date-stamp">{formatDate(date, { weekday: "long", day: "numeric", month: "long" })}</span>;
}
export function VehicleLine({ booking }: { booking: Booking }) {
  return <span className="vehicle-line"><CarFront size={15} /> {booking.vehicle.model} <i /> <span>{displayPlate(booking.vehicle.plate_masked)}</span></span>;
}

/** The Google "G", drawn in its own colours for the sign-in button. */
export function GoogleMark() {
  return <svg viewBox="0 0 48 48" width={18} height={18} aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>;
}
