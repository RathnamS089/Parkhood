import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { PlannedFeature } from "@/components/layout/coming-soon";

export const metadata: Metadata = { title: "Manage listings" };

export default function Page() {
  return (
    <>
      <PageHeader title="Manage listings" />
      <PlannedFeature phase={2} title="Manage listings" description="Create, edit, pause and track verification of your parking spaces." />
    </>
  );
}
