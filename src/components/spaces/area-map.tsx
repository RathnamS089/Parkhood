"use client";
import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/misc";

const LeafletMap = dynamic(() => import("@/components/explore/leaflet-map"), {
  ssr: false,
  loading: () => <Skeleton className="size-full rounded-none" />,
});

/** Approximate area only: a soft circle, never the gate. */
export function AreaMap({ lat, lng, radiusM = 180 }: { lat: number; lng: number; radiusM?: number }) {
  return (
    <div className="pf-map h-64 overflow-hidden rounded-2xl border-2 border-foreground sm:h-72">
      <LeafletMap center={{ lat, lng }} areaCircle={{ lat, lng, radiusM }} zoom={16} className="size-full" />
    </div>
  );
}
