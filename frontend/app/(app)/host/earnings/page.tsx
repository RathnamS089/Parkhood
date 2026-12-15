import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { EarningsPanel } from "@/components/host/earnings-panel";
import { requireHost } from "@backend/lib/auth";

export const metadata: Metadata = { title: "Earnings and payouts" };

export default async function Page() {
  await requireHost("/host/earnings");
  return (
    <>
      <PageHeader title="Earnings and payouts" description="Every paid booking, ParkFee's commission, refunds and your payout requests." />
      <EarningsPanel />
    </>
  );
}
