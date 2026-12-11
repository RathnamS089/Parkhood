import { Suspense } from "react";
import { notFound } from "next/navigation";
import { RushDemoScreen } from "@/components/driver/screens/rush-demo";

export const metadata = { title: "Rush hour simulator" };

/** MOCK ONLY: load demo for the waiting room and holds. Not available in shared mode. */
export default function Page() {
  if (process.env.NEXT_PUBLIC_APP_MODE === "shared") notFound();
  return <Suspense><RushDemoScreen /></Suspense>;
}
