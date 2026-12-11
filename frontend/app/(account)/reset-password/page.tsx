import { Suspense } from "react";
import { ResetPasswordScreen } from "@/components/driver/screens/auth";

export const metadata = { title: "Reset password" };

export default function Page() {
  return <Suspense><ResetPasswordScreen /></Suspense>;
}
