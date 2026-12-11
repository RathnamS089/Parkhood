import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ListingWizard } from "@/components/listings/wizard";
import { requireOnboarded } from "@/lib/auth";
import { parseLotPrefill } from "@/lib/lot-prefill";
import { publicEnv } from "@/lib/env";
import { commissionBps, loadListing } from "@/lib/listing-data";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Edit listing" };

export default async function EditListingPage({ params, searchParams }: PageProps<"/host/listings/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const s = await requireOnboarded(`/host/listings/${id}`);
  if (!s.roles.includes("host")) redirect("/host/start");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const [bundle, bps] = await Promise.all([loadListing(supabase, id), commissionBps(supabase)]);
  if (!bundle || bundle.property.host_id !== s.userId) notFound();
  if (bundle.property.status === "archived") redirect("/host/listings");
  const step = Number(Array.isArray(sp.step) ? sp.step[0] : sp.step) || 1;

  return (
    <>
      <Link href="/host/listings" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Your listings</Link>
      <h1 className="mb-8 font-display text-5xl font-black leading-[0.9] sm:text-6xl">{bundle.property.title === "Untitled parking" ? "New listing" : bundle.property.title}</h1>
      <ListingWizard
        key={id}
        bundle={bundle}
        step={step}
        userId={s.userId}
        commissionBps={bps}
        mapsKey={publicEnv.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY}
        supabaseUrl={publicEnv.NEXT_PUBLIC_SUPABASE_URL}
        lotPrefill={step === 1 ? parseLotPrefill(sp) : null}
      />
    </>
  );
}
