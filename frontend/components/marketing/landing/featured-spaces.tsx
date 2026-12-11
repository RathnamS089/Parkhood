"use client";
import { DEFAULT_CENTER } from "@shared/driver/config";
import { useAsync } from "@/driver/hooks/use-async";
import { parkingService } from "@/driver/services";
import { ParkingCard, ParkingCardSkeleton } from "@/components/driver/parking-card";

/** A row of real spaces from the listings, so the page shows the product, not a promise. */
export function FeaturedSpaces() {
  const spaces = useAsync(() => parkingService.nearby({ lat: DEFAULT_CENTER.lat, lng: DEFAULT_CENTER.lng }, 4), []);
  if (spaces.error) return null;
  return (
    <ul className="grid gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
      {spaces.loading || !spaces.data
        ? Array.from({ length: 4 }, (_, i) => <li key={i}><ParkingCardSkeleton /></li>)
        : spaces.data.slice(0, 4).map((p) => <li key={p.id}><ParkingCard p={p} href={`/parking/${p.id}`} showAvailability={false} /></li>)}
    </ul>
  );
}
