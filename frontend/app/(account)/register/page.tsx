import { Suspense } from "react";
import { RegisterScreen } from "@/components/driver/screens/auth";

export const metadata = { title: "Create account" };

export default function Page() {
  return <Suspense><RegisterScreen /></Suspense>;
}
