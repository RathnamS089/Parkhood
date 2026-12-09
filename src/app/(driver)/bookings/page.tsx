import { Suspense } from "react";
import { AuthGuard } from "@/components/driver/auth-guard";
import { BookingsScreen } from "@/components/driver/screens/bookings";

export const metadata = { title: "My bookings" };

export default function BookingsPage() {
  return <Suspense><AuthGuard><BookingsScreen /></AuthGuard></Suspense>;
}
