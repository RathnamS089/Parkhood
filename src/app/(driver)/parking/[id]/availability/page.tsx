import { Suspense } from "react";
import { AvailabilityScreen } from "@/components/driver/screens/availability";
import { ClientOnly, Skeleton } from "@/components/driver/ui";

export const metadata = { title: "Choose your time" };

// The day strip and timeline depend on "now", so they render on the device only.
const fallback = <div className="mx-auto max-w-3xl space-y-4 p-4"><Skeleton className="h-14" /><Skeleton className="h-16" /><Skeleton className="h-40" /></div>;

export default async function AvailabilityPage({ params }: PageProps<"/parking/[id]/availability">) {
  const { id } = await params;
  return <Suspense fallback={fallback}><ClientOnly fallback={fallback}><AvailabilityScreen id={id} /></ClientOnly></Suspense>;
}
