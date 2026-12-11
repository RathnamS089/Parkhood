import { Suspense } from "react";
import { AuthGuard } from "@/components/driver/auth-guard";
import { ProfileScreen } from "@/components/driver/screens/account";

export const metadata = { title: "Profile" };

export default function Page() {
  return <Suspense><AuthGuard><ProfileScreen /></AuthGuard></Suspense>;
}
