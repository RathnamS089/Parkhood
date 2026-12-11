import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ParkingSquare } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card } from "@/components/ui/card";
import { Badge, EmptyState, Notice } from "@/components/ui/misc";
import { ListingActions, NewListingButton } from "@/components/listings/listing-actions";
import { requireOnboarded } from "@/lib/auth";
import { parseLotPrefill, prefillQuery } from "@/lib/lot-prefill";
import { publicEnv } from "@/lib/env";
import { STATUS_LABEL, listingPhotoUrl } from "@/lib/listing";
import { createClient } from "@/lib/supabase/server";
import { formatINR } from "@/lib/utils";

export const metadata: Metadata = { title: "Your listings" };

export default async function ListingsPage({ searchParams }: PageProps<"/host/listings">) {
  const sp = await searchParams;
  // Arriving from "List it" on a public lot in the driver app.
  const lot = parseLotPrefill(sp);
  const back = lot ? `/host/listings?${prefillQuery(lot).slice(1)}` : "/host/listings";
  const s = await requireOnboarded(back);
  if (!s.roles.includes("host")) redirect("/host/start");
  const supabase = await createClient();
  const { data: rows } = await supabase
    .from("properties")
    .select("id, title, locality, status, is_demo, rejection_reason, updated_at, property_pricing(hourly_paise), parking_images(storage_path, kind, sort_order), parking_spaces(id, is_active)")
    .eq("host_id", s.userId)
    .order("updated_at", { ascending: false });
  const listings = rows ?? [];
  const missing = await Promise.all(listings.map((l) => supabase.rpc("listing_missing_items", { p_property_id: l.id }).then((r) => (r.data as string[] | null) ?? [])));

  return (
    <>
      <PageHeader title="Your listings" description="Drafts, listings awaiting checks, and live spaces." action={<NewListingButton />} />
      {lot && (
        <div className="mb-6">
          <Notice title={`List ${lot.name || "this parking lot"} on ParkFee`}>
            <p>Only list a lot you own or run. The pin starts on the lot from the map; you fill in the rest and our team checks it before drivers can book.</p>
            <div className="mt-3"><NewListingButton label="Start this listing" query={prefillQuery(lot)} /></div>
          </Notice>
        </div>
      )}
      {listings.length === 0 ? (
        <EmptyState icon={<ParkingSquare />} title="No spaces yet" description="It takes about 10 minutes. Have your phone ready to take a few photos." action={<NewListingButton label="List your first space" />} />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {listings.map((l, i) => {
            const st = STATUS_LABEL[l.status] ?? STATUS_LABEL.draft;
            const imgs = (l.parking_images ?? []) as { storage_path: string; kind: string; sort_order: number }[];
            const cover = imgs.find((x) => x.kind === "space") ?? imgs[0];
            const price = (l.property_pricing as unknown as { hourly_paise: number } | null)?.hourly_paise;
            const spaces = ((l.parking_spaces ?? []) as { is_active: boolean }[]).filter((x) => x.is_active).length;
            const todo = missing[i].length;
            return (
              <li key={l.id}>
                <Card className="pf-lift flex gap-4 p-3">
                  <Link href={`/host/listings/${l.id}?step=${l.status === "draft" && todo ? 1 : 9}`} className="flex min-w-0 flex-1 gap-4">
                    {cover ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={listingPhotoUrl(publicEnv.NEXT_PUBLIC_SUPABASE_URL, cover.storage_path)} alt="" className="size-24 shrink-0 rounded-2xl object-cover" />
                    ) : <div className="pf-halftone size-24 shrink-0 rounded-2xl bg-deep" />}
                    <div className="min-w-0 py-1">
                      <div className="flex flex-wrap gap-1">
                        <Badge tone={st.tone}>{st.label}</Badge>
                        {l.is_demo && <Badge tone="demo">Demo</Badge>}
                      </div>
                      <p className="mt-1 truncate font-display text-2xl font-extrabold leading-tight">{l.title}</p>
                      <p className="truncate text-sm text-muted-foreground">
                        {[l.locality, spaces ? `${spaces} space${spaces > 1 ? "s" : ""}` : null, price ? `${formatINR(price)}/hr` : null].filter(Boolean).join(" · ") || "Not filled in yet"}
                      </p>
                      {l.status === "draft" && <p className="mt-1 font-mono text-[11px] text-muted-foreground">{todo ? `${todo} thing${todo > 1 ? "s" : ""} left to fill in` : "Ready to submit"}</p>}
                      {l.status === "rejected" && <p className="mt-1 line-clamp-2 text-xs text-destructive">{l.rejection_reason}</p>}
                    </div>
                  </Link>
                  <ListingActions id={l.id} status={l.status} />
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
