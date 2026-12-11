import { Suspense } from "react";
import { AuthGuard } from "@/components/driver/auth-guard";
import { ReceiptScreen } from "@/components/driver/screens/receipt";

export const metadata = { title: "Receipt" };

export default async function Page({ params }: PageProps<"/bookings/[id]/receipt">) {
  const { id } = await params;
  return <Suspense><AuthGuard><ReceiptScreen id={id} /></AuthGuard></Suspense>;
}
