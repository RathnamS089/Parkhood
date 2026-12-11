import { Suspense } from "react";
import { AuthGuard } from "@/components/driver/auth-guard";
import { RewardsScreen } from "@/components/driver/screens/rewards";

export const metadata = { title: "Rewards" };

export default function Page() {
  return <Suspense><AuthGuard><RewardsScreen /></AuthGuard></Suspense>;
}
