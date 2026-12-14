import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarDays, ParkingSquare, Wallet } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card } from "@/components/ui/card";
import { Badge, Notice } from "@/components/ui/misc";
import { NewListingButton } from "@/components/listings/listing-actions";
import { BookingRequests } from "@/components/host/booking-requests";
import { requireOnboarded } from "@backend/lib/auth";
import { createClient } from "@backend/lib/supabase/server";
import { formatINR } from "@/lib/utils";

export const metadata: Metadata = { title: "Host dashboard" };

export default async function HostDashboard() {
  const s = await requireOnboarded("/host");
  if (!s.roles.includes("host")) redirect("/host/start");
  const supabase = await createClient();
  const [{ data: host }, { count: listings }, { count: upcoming }, { data: earnings }] = await Promise.all([
    supabase.from("hosts").select("*").eq("user_id", s.userId).single(),
    supabase.from("properties").select("id", { count: "exact", head: true }).eq("host_id", s.userId).neq("status", "archived"),
    supabase.from("bookings").select("id", { count: "exact", head: true }).eq("host_id", s.userId).in("status", ["confirmed", "checked_in", "active"]),
    supabase.from("host_earnings").select("net_paise, status").eq("host_id", s.userId).neq("status", "reversed"),
  ]);
  const earned = (earnings ?? []).reduce((sum, e) => sum + e.net_paise, 0);
  const stats = [
    { label: "Active listings", value: String(listings ?? 0), Icon: ParkingSquare, href: "/host/listings" },
    { label: "Upcoming and active bookings", value: String(upcoming ?? 0), Icon: CalendarDays, href: "/host/calendar" },
    { label: "Total earnings", value: formatINR(earned), Icon: Wallet, href: "/host/earnings" },
  ];
  return (
    <>
      <PageHeader title="Host dashboard" description={`Welcome, ${s.profile.full_name?.split(" ")[0] ?? "host"}.`} />
      {host?.vacation_mode && <div className="mb-4"><Notice tone="warning" title="Vacation mode is on">Your listings are hidden from new searches.</Notice></div>}
      <BookingRequests />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        {stats.map(({ label, value, Icon, href }) => (
          <Link key={label} href={href}>
            <Card className="pf-lift p-5">
              <Icon className="size-5 text-accent-text" aria-hidden />
              <p className="mt-3 font-display text-5xl font-black leading-none">{value}</p>
              <p className="text-sm text-muted-foreground">{label}</p>
            </Card>
          </Link>
        ))}
      </div>
      <Card className="mb-6 flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <p className="font-medium">Payouts</p>
          <p className="text-sm text-muted-foreground">
            {host?.payout_account_status === "active" ? "Request a payout from Earnings." : "Request a payout from Earnings and ParkFee pays it by bank transfer. Automatic Razorpay payouts come later."}
          </p>
        </div>
        <Link href="/host/earnings">
          <Badge tone={host?.payout_account_status === "active" ? "success" : "neutral"}>
            {host?.payout_account_status === "active" ? "Razorpay connected" : "Paid by bank transfer"}
          </Badge>
        </Link>
      </Card>
      <Card className="relative overflow-hidden bg-deep p-6 text-paper">
        <p className="font-mono text-xs text-paper/70">About 10 minutes</p>
        <p className="mt-1 font-display text-4xl font-black leading-none">{listings ? "List another space" : "List your first space"}</p>
        <p className="mt-2 max-w-md text-sm text-paper/80">Pin it on the map, add a few photos, choose when it's free and what it costs. Our team checks it before it goes live.</p>
        <div className="mt-4"><NewListingButton label="Add a parking space" /></div>
      </Card>
    </>
  );
}
