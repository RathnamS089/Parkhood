import { Suspense } from "react";
import { AuthGuard } from "@/components/driver/auth-guard";
import { NotificationsScreen } from "@/components/driver/screens/account";

export const metadata = { title: "Notifications" };

export default function Page() {
  return <Suspense><AuthGuard><NotificationsScreen /></AuthGuard></Suspense>;
}
