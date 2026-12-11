import { Suspense } from "react";
import { HelpScreen } from "@/components/driver/screens/account";

export const metadata = { title: "Help and support" };

export default function Page() {
  return <Suspense><HelpScreen /></Suspense>;
}
