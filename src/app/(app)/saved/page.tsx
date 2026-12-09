import type { Metadata } from "next";
import Link from "next/link";
import { Bookmark } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { UnsaveButton } from "@/components/saved/unsave-button";
import { Badge, EmptyState } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { requireOnboarded } from "@/lib/auth";
import { publicEnv } from "@/lib/env";
import { listingPhotoUrl } from "@/lib/listing";
import { createClient } from "@/lib/supabase/server";
import { formatINR } from "@/lib/utils";

export const metadata: Metadata = { title: "Saved" };

interface SavedProperty {
  id: string; title: string; locality: string | null; status: string; is_demo: boolean;
  property_pricing: { hourly_paise: number } | null;
  parking_images: { storage_path: string; kind: string; sort_order: number }[];
}

export default async function SavedPage() {
  await requireOnboarded("/saved");
  const supabase = await createClient();
  const { data } = await supabase.from("saved_properties")
    .select("property_id, properties(id, title, locality, status, is_demo, property_pricing(hourly_paise), parking_images(storage_path, kind, sort_order))")
    .order("created_at", { ascending: false });
  // RLS hides listings that were unpublished since they were saved.
  const rows = (data ?? []).map((r) => r.properties as unknown as SavedProperty | null).filter((p): p is SavedProperty => !!p);

  return (
    <>
      <PageHeader title="Saved spaces" description="Your regular spots, one tap away." />
      {!rows.length ? (
        <EmptyState icon={<Bookmark />} title="Nothing saved yet" description="Tap the bookmark on any space to keep it handy for your regular trips."
          action={<Button asChild variant="accent"><Link href="/explore">Explore parking</Link></Button>} />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((p) => {
            const cover = [...p.parking_images].sort((a, b) => Number(b.kind === "space") - Number(a.kind === "space") || a.sort_order - b.sort_order)[0];
            const live = p.status === "published";
            return (
              <li key={p.id} className="pf-lift relative grid grid-cols-[5.5rem_minmax(0,1fr)] gap-3 rounded-2xl border-2 border-foreground/10 bg-card p-3">
                <div className="pf-halftone relative aspect-square overflow-hidden rounded-xl bg-deep">
                  {cover && publicEnv.NEXT_PUBLIC_SUPABASE_URL
                    // eslint-disable-next-line @next/next/no-img-element -- Supabase storage URL
                    ? <img src={listingPhotoUrl(publicEnv.NEXT_PUBLIC_SUPABASE_URL, cover.storage_path)} alt="" className="size-full object-cover" loading="lazy" />
                    : <span className="absolute inset-0 grid place-items-center font-display text-3xl text-paper/80">P</span>}
                </div>
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 font-semibold leading-snug">
                      {live ? <Link href={`/spaces/${p.id}`} className="after:absolute after:inset-0 hover:underline">{p.title}</Link> : p.title}
                    </p>
                    <UnsaveButton id={p.id} title={p.title} />
                  </div>
                  <p className="truncate text-sm text-muted-foreground">{p.locality ?? "Bengaluru"}</p>
                  <div className="mt-auto flex items-center justify-between gap-2">
                    <span className="flex gap-1">{p.is_demo && <Badge tone="demo">Demo</Badge>}{!live && <Badge tone="warning">Not taking bookings</Badge>}</span>
                    {p.property_pricing && <span className="font-mono text-xs">{formatINR(p.property_pricing.hourly_paise)}/h</span>}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
