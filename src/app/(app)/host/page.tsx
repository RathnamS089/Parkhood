import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarDays, ParkingSquare, Wallet } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card } from "@/components/ui/card";
import { Badge, Notice } from "@/components/ui/misc";
import { PlannedFeature } from "@/components/layout/coming-soon";
import { requireOnboarded } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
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
    supabase.from("host_earnings").select("net_paise, status").eq("host_id", s.userId),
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
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        {stats.map(({ label, value, Icon, href }) => (
          <Link key={label} href={href}>
            <Card className="p-5 transition-transform hover:-translate-y-0.5">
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
          <p className="text-sm text-muted-foreground">Link a bank account through Razorpay to receive earnings.</p>
        </div>
        <Badge tone={host?.payout_account_status === "active" ? "success" : "warning"}>
          {host?.payout_account_status === "active" ? "Connected" : "Not connected"}
        </Badge>
      </Card>
      <PlannedFeature phase={2} title="Add a parking space" description="The guided 9-step listing flow with photos, AI listing help, availability, pricing and verification." />
    </>
  );
}
