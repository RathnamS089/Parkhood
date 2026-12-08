import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card } from "@/components/ui/card";
import { Badge, EmptyState } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { requireOnboarded } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatIST, formatINR } from "@/lib/utils";

export const metadata: Metadata = { title: "Bookings" };

export default async function BookingsPage() {
  const s = await requireOnboarded();
  const supabase = await createClient();
  const { data: bookings, error } = await supabase
    .from("bookings")
    .select("id, code, status, starts_at, ends_at, total_paise, properties(title, locality)")
    .eq("driver_id", s.userId)
    .order("starts_at", { ascending: false })
    .limit(50);

  return (
    <>
      <PageHeader title="Your bookings" />
      {error ? (
        <EmptyState title="Could not load bookings" description="Please refresh the page." />
      ) : !bookings?.length ? (
        <EmptyState icon={<CalendarDays />} title="No bookings yet" description="When you book a space, it shows up here with directions and check-in details."
          action={<Button asChild variant="accent"><Link href="/explore">Find parking</Link></Button>} />
      ) : (
        <ul className="space-y-3">
          {bookings.map((b) => {
            const p = b.properties as unknown as { title: string; locality: string | null } | null;
            return (
              <li key={b.id}>
                <Card className="flex items-center justify-between p-4">
                  <div>
                    <p className="font-medium">{p?.title}</p>
                    <p className="text-sm text-muted-foreground">{formatIST(b.starts_at)} → {formatIST(b.ends_at, { timeStyle: "short" })}</p>
                  </div>
                  <div className="text-right">
                    <Badge>{b.status.replace("_", " ")}</Badge>
                    <p className="mt-1 text-sm font-medium">{formatINR(b.total_paise)}</p>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
