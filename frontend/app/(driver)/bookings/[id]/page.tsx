import { Suspense } from "react";
import { AuthGuard } from "@/components/driver/auth-guard";
import { BookingDetailsScreen } from "@/components/driver/screens/booking-details";

export const metadata = { title: "Booking" };

export default async function Page({ params }: PageProps<"/bookings/[id]">) {
  const { id } = await params;
  return <Suspense><AuthGuard><BookingDetailsScreen id={id} /></AuthGuard></Suspense>;
}
