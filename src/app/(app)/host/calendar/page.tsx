import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { PlannedFeature } from "@/components/layout/coming-soon";

export const metadata: Metadata = { title: "Availability calendar" };

export default function Page() {
  return (
    <>
      <PageHeader title="Availability calendar" />
      <PlannedFeature phase={2} title="Availability calendar" description="Weekly schedules, blocked dates, buffers and upcoming bookings in one view." />
    </>
  );
}
