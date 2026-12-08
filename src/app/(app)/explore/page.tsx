import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { PlannedFeature } from "@/components/layout/coming-soon";
import { requireOnboarded } from "@/lib/auth";

export const metadata: Metadata = { title: "Explore" };

export default async function ExplorePage() {
  const s = await requireOnboarded();
  return (
    <>
      <PageHeader title={`Hi ${s.profile.full_name?.split(" ")[0] ?? "there"}`} description="Where are you heading?" />
      <PlannedFeature phase={3} title="Map search"
        description="Search by destination, landmark or metro station, with live availability, vehicle fit and walking distance." />
    </>
  );
}
