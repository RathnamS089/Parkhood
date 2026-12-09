import { Suspense } from "react";
import { AuthGuard } from "@/components/driver/auth-guard";
import { CheckOutScreen } from "@/components/driver/screens/check-out";

export const metadata = { title: "Check-out" };

export default async function Page({ params }: PageProps<"/bookings/[id]/check-out">) {
  const { id } = await params;
  return <Suspense><AuthGuard><CheckOutScreen id={id} /></AuthGuard></Suspense>;
}
