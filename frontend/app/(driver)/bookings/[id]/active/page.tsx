import { Suspense } from "react";
import { AuthGuard } from "@/components/driver/auth-guard";
import { ActiveScreen } from "@/components/driver/screens/active";

export const metadata = { title: "Parked now" };

export default async function Page({ params }: PageProps<"/bookings/[id]/active">) {
  const { id } = await params;
  return <Suspense><AuthGuard><ActiveScreen id={id} /></AuthGuard></Suspense>;
}
