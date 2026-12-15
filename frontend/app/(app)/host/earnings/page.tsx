import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { EarningsPanel } from "@/components/host/earnings-panel";

export const metadata: Metadata = { title: "Earnings and payouts" };

export default function Page() {
  return (
    <>
      <PageHeader title="Earnings and payouts" description="Every paid booking, ParkFee's commission, refunds and your payout requests." />
      <EarningsPanel />
    </>
  );
}
