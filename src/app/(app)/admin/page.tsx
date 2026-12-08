import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { Card } from "@/components/ui/card";
import { PlannedFeature } from "@/components/layout/coming-soon";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Admin" };

export default async function AdminPage() {
  await requireAdmin();
  const supabase = await createClient();
  const count = async (table: string, filter?: (q: ReturnType<typeof base>) => ReturnType<typeof base>) => {
    const q = base(table);
    const { count } = await (filter ? filter(q) : q);
    return count ?? 0;
  };
  function base(table: string) {
    return supabase.from(table).select("*", { count: "exact", head: true });
  }
  const [users, hosts, published, pending, bookings, active] = await Promise.all([
    count("profiles"),
    count("hosts"),
    count("properties", (q) => q.eq("status", "published")),
    count("properties", (q) => q.eq("status", "pending_verification")),
    count("bookings"),
    count("bookings", (q) => q.in("status", ["confirmed", "checked_in", "active"])),
  ]);
  const stats = [
    ["Users", users], ["Hosts", hosts], ["Published listings", published],
    ["Awaiting verification", pending], ["Bookings", bookings], ["Live bookings", active],
  ] as const;
  return (
    <>
      <PageHeader title="Admin overview" description="Live counts from the database." action={<Link href="/admin/listings" className="pf-underline font-semibold">Verification queue →</Link>} />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3">
        {stats.map(([label, value]) => (
          <Card key={label} className={label === "Awaiting verification" ? "pf-lift relative p-4" : "p-4"}>
            <p className="font-display text-5xl font-black leading-none">{value}</p>
            <p className="text-sm text-muted-foreground">{label}</p>
            {label === "Awaiting verification" && <Link href="/admin/listings" className="absolute inset-0" aria-label="Open the verification queue" />}
          </Card>
        ))}
      </div>
      <PlannedFeature phase={6} title="Management tools" description="Bookings, refunds, disputes, audit logs, configuration and analytics." />
    </>
  );
}
