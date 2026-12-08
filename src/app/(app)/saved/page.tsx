import type { Metadata } from "next";
import Link from "next/link";
import { Bookmark } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { requireOnboarded } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Saved" };

export default async function SavedPage() {
  await requireOnboarded();
  const supabase = await createClient();
  const { data } = await supabase.from("saved_properties").select("property_id, properties(title, locality)").order("created_at", { ascending: false });
  return (
    <>
      <PageHeader title="Saved spaces" />
      {!data?.length ? (
        <EmptyState icon={<Bookmark />} title="Nothing saved yet" description="Tap the bookmark on any space to keep it handy for your regular trips."
          action={<Button asChild variant="accent"><Link href="/explore">Explore parking</Link></Button>} />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {data.map((row) => {
            const p = row.properties as unknown as { title: string; locality: string | null } | null;
            return (
              <li key={row.property_id}><Card className="p-4"><p className="font-medium">{p?.title}</p><p className="text-sm text-muted-foreground">{p?.locality}</p></Card></li>
            );
          })}
        </ul>
      )}
    </>
  );
}
