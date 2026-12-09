import { Suspense } from "react";
import { ExploreScreen } from "@/components/driver/screens/explore";

export const metadata = { title: "Find parking" };

export default function ExplorePage() {
  return <Suspense><ExploreScreen /></Suspense>;
}
