import { Suspense } from "react";
import { AuthGuard } from "@/components/driver/auth-guard";
import { SettingsScreen } from "@/components/driver/screens/account";

export const metadata = { title: "Settings" };

export default function Page() {
  return <Suspense><AuthGuard><SettingsScreen /></AuthGuard></Suspense>;
}
