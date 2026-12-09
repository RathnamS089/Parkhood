import { Suspense } from "react";
import { AuthGuard } from "@/components/driver/auth-guard";
import { VehiclesScreen } from "@/components/driver/screens/vehicles";

export const metadata = { title: "My vehicles" };

export default function VehiclesPage() {
  return <Suspense><AuthGuard><VehiclesScreen /></AuthGuard></Suspense>;
}
