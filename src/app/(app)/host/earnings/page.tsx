import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { PlannedFeature } from "@/components/layout/coming-soon";

export const metadata: Metadata = { title: "Earnings and payouts" };

export default function Page() {
  return (
    <>
      <PageHeader title="Earnings and payouts" />
      <PlannedFeature phase={6} title="Earnings and payouts" description="Per-booking earnings, commission breakdown, transaction history and Razorpay payouts." />
    </>
  );
}
