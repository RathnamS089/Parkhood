import { Suspense } from "react";
import { AuthGuard } from "@/components/driver/auth-guard";
import { CheckoutScreen } from "@/components/driver/screens/checkout";

export const metadata = { title: "Checkout" };

export default function CheckoutPage() {
  return <Suspense><AuthGuard><CheckoutScreen /></AuthGuard></Suspense>;
}
