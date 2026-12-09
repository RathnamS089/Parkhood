import { Suspense } from "react";
import { AuthGuard } from "@/components/driver/auth-guard";
import { VehicleFormScreen } from "@/components/driver/screens/vehicles";

export const metadata = { title: "Add vehicle" };

export default function NewVehiclePage() {
  return <Suspense><AuthGuard><VehicleFormScreen /></AuthGuard></Suspense>;
}
