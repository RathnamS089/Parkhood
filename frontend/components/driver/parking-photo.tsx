/* eslint-disable @next/next/no-img-element -- photos come from Supabase Storage or local demo files */
import type { Photo } from "@shared/driver/types";
import { cn } from "@/lib/utils";

export function ParkingPhoto({ photo, className, sizes }: { photo: Photo; className?: string; sizes?: string }) {
  return (
    <img src={photo.url} alt={photo.alt} sizes={sizes} loading="lazy" decoding="async" className={cn("size-full object-cover", className)}
      title={photo.credit ? `Photo: ${photo.credit.author} (${photo.credit.licence})` : undefined} />
  );
}

/** Credits for freely licensed photos, as their licences ask. Renders nothing for the host's own photos. */
export function PhotoCredits({ photos, className, label = "Image credits" }: { photos: Photo[]; className?: string; label?: string }) {
  const credited = photos.filter((p) => p.credit);
  if (!credited.length) return null;
  const seen = new Set<string>();
  const unique = credited.filter((p) => (seen.has(p.credit!.source_url) ? false : (seen.add(p.credit!.source_url), true)));
  return (
    <span className={cn("block text-xs text-muted-foreground", className)}>
      {label}:{" "}
      {unique.map((p, i) => (
        <span key={p.id}>
          {i > 0 && "; "}
          <a href={p.credit!.source_url} target="_blank" rel="noreferrer" className="underline decoration-dotted underline-offset-2 hover:text-foreground">{p.credit!.author}</a>
          {", "}
          {p.credit!.licence_url ? <a href={p.credit!.licence_url} target="_blank" rel="noreferrer" className="hover:text-foreground">{p.credit!.licence}</a> : p.credit!.licence}
        </span>
      ))}
    </span>
  );
}
