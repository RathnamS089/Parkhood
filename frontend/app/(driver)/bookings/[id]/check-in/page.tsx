import { Suspense } from "react";
import { AuthGuard } from "@/components/driver/auth-guard";
import { CheckInScreen } from "@/components/driver/screens/check-in";

export const metadata = { title: "Check in" };

export default async function Page({ params }: PageProps<"/bookings/[id]/check-in">) {
  const { id } = await params;
  return <Suspense><AuthGuard><CheckInScreen id={id} /></AuthGuard></Suspense>;
}
