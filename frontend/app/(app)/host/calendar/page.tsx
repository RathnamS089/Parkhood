import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarRange } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/ui/misc";
import { CalendarBoard, type BookingSpan, type ExceptionSpan } from "@/components/calendar/calendar-board";
import { NewListingButton } from "@/components/listings/listing-actions";
import { requireOnboarded } from "@backend/lib/auth";
import { parseMultirange, parseRange } from "@shared/lib/ranges";
import { createClient } from "@backend/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Availability calendar" };

const DAYS = 14;

export default async function CalendarPage({ searchParams }: PageProps<"/host/calendar">) {
  const s = await requireOnboarded("/host/calendar");
  if (!s.roles.includes("host")) redirect("/host/start");
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: listings } = await supabase
    .from("properties").select("id, title, status").eq("host_id", s.userId).neq("status", "archived").order("created_at");
  if (!listings?.length) {
    return (
      <>
        <PageHeader title="Availability calendar" />
        <EmptyState icon={<CalendarRange />} title="Nothing to show yet" description="Add a parking space and its weekly hours will show up here." action={<NewListingButton />} />
      </>
    );
  }
  const selected = listings.find((l) => l.id === sp.listing) ?? listings[0];

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const from = new Date(`${today}T00:00:00+05:30`);
  const to = new Date(from.getTime() + DAYS * 86_400_000);
  const days = Array.from({ length: DAYS }, (_, i) => new Date(from.getTime() + i * 86_400_000 + 6 * 3_600_000).toISOString().slice(0, 10));

  const [openRes, bookingsRes, exRes] = await Promise.all([
    supabase.rpc("property_open_ranges", { p_property_id: selected.id, p_from: from.toISOString(), p_to: to.toISOString() }),
    supabase.from("bookings").select("code, status, starts_at, ends_at, parking_spaces(label)")
      .eq("property_id", selected.id).lt("starts_at", to.toISOString()).gt("ends_at", from.toISOString())
      .in("status", ["pending_approval", "payment_pending", "confirmed", "checked_in", "active", "extension_requested", "overstayed", "completed"]),
    supabase.from("availability_exceptions").select("id, kind, during, reason").eq("property_id", selected.id),
  ]);
  const bookings: BookingSpan[] = (bookingsRes.data ?? []).map((b) => ({
    code: b.code, status: b.status, start: b.starts_at, end: b.ends_at,
    space: (b.parking_spaces as unknown as { label: string } | null)?.label ?? "",
  }));
  const exceptions: ExceptionSpan[] = (exRes.data ?? []).flatMap((x) => {
    const r = parseRange(x.during);
    return r && new Date(r.end) > from ? [{ id: x.id, kind: x.kind, reason: x.reason, ...r }] : [];
  }).sort((a, b) => a.start.localeCompare(b.start));

  return (
    <>
      <PageHeader title="Availability calendar" description="The next two weeks, in Bengaluru time. Change your weekly hours from the listing's Availability step." />
      {listings.length > 1 && (
        <nav aria-label="Choose listing" className="mb-4 flex gap-2 overflow-x-auto">
          {listings.map((l) => (
            <Link key={l.id} href={`?listing=${l.id}`} aria-current={l.id === selected.id ? "page" : undefined}
              className={cn("shrink-0 rounded-full border-2 px-4 py-1.5 text-sm font-semibold", l.id === selected.id ? "border-foreground bg-primary text-primary-foreground" : "border-foreground/20")}>
              {l.title}
            </Link>
          ))}
        </nav>
      )}
      <p className="mb-4 text-sm"><Link className="underline" href={`/host/listings/${selected.id}?step=5`}>Edit weekly hours for {selected.title}</Link></p>
      <CalendarBoard listingId={selected.id} days={days} open={parseMultirange(openRes.data as string | null)} bookings={bookings} exceptions={exceptions} />
    </>
  );
}
