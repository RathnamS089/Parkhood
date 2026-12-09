/* eslint-disable @next/next/no-img-element -- photos come from Supabase Storage or local mock SVGs */
import type { Photo } from "@/driver/types";
import { cn } from "@/lib/utils";

export function ParkingPhoto({ photo, className, sizes }: { photo: Photo; className?: string; sizes?: string }) {
  return <img src={photo.url} alt={photo.alt} sizes={sizes} loading="lazy" decoding="async" className={cn("size-full object-cover", className)} />;
}
