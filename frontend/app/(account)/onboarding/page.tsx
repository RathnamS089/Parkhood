import { Suspense } from "react";
import { OnboardingScreen } from "@/components/driver/screens/auth";

export const metadata = { title: "Welcome" };

export default function Page() {
  return <Suspense><OnboardingScreen /></Suspense>;
}
