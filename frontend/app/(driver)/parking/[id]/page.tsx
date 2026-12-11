import { Suspense } from "react";
import { ParkingDetailsScreen } from "@/components/driver/screens/parking-details";

export const metadata = { title: "Parking details" };

export default async function ParkingPage({ params }: PageProps<"/parking/[id]">) {
  const { id } = await params;
  return <Suspense><ParkingDetailsScreen id={id} /></Suspense>;
}
