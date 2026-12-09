import { Suspense } from "react";
import { AuthGuard } from "@/components/driver/auth-guard";
import { VehicleFormScreen } from "@/components/driver/screens/vehicles";

export const metadata = { title: "Edit vehicle" };

export default async function EditVehiclePage({ params }: PageProps<"/vehicles/[id]/edit">) {
  const { id } = await params;
  return <Suspense><AuthGuard><VehicleFormScreen id={id} /></AuthGuard></Suspense>;
}
