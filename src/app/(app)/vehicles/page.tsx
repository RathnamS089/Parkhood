import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { requireOnboarded } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Vehicle } from "@/types/db";
import { VehicleManager } from "./vehicle-manager";

export const metadata: Metadata = { title: "My vehicles" };

export default async function VehiclesPage() {
  await requireOnboarded();
  const supabase = await createClient();
  const { data } = await supabase.from("vehicles").select("*").order("created_at");
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="My vehicles" description="We use these to show only spaces your vehicle fits." />
      <VehicleManager initial={(data ?? []) as Vehicle[]} />
    </div>
  );
}
