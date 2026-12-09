import { Suspense } from "react";
import { AuthGuard } from "@/components/driver/auth-guard";
import { SavedScreen } from "@/components/driver/screens/account";

export const metadata = { title: "Saved parking" };

export default function Page() {
  return <Suspense><AuthGuard><SavedScreen /></AuthGuard></Suspense>;
}
