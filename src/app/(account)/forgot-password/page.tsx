import { Suspense } from "react";
import { ForgotPasswordScreen } from "@/components/driver/screens/auth";

export const metadata = { title: "Forgot password" };

export default function Page() {
  return <Suspense><ForgotPasswordScreen /></Suspense>;
}
