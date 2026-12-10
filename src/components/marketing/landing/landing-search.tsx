"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { defaultTrip, tripToParams } from "@/driver/lib/trip";
import { PlaceSearch } from "@/components/driver/map-screen";
import { Button } from "@/components/driver/ui";

/** The hero's search: pick a place and go straight to the spaces near it, or type and press the button. */
export function LandingSearch() {
  const router = useRouter();
  const [q, setQ] = useState("");
  return (
    <form
      className="flex flex-col gap-3 sm:flex-row"
      onSubmit={(e) => { e.preventDefault(); router.push(q.trim() ? `/explore?q=${encodeURIComponent(q.trim())}` : "/explore"); }}
    >
      <PlaceSearch
        className="flex-1"
        inputClassName="h-14 rounded-2xl"
        placeholder="Where are you going?"
        onQueryChange={setQ}
        onSelect={(p) => router.push(`/explore?${tripToParams({ ...defaultTrip(), dest: { name: p.name, lat: p.location.lat, lng: p.location.lng } })}`)}
      />
      <Button type="submit" size="lg" className="h-14 rounded-2xl px-7">Find parking</Button>
    </form>
  );
}
