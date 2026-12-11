import { cn } from "@/lib/utils";

/**
 * ParkFee mark: a location pin with a P, standing on a folded map.
 * Flat fills and no ids, so any number of copies can share a page.
 * `compact` drops the map for very small sizes (favicons, 16 to 20 px).
 */
export function BrandMark({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <svg viewBox={compact ? "8 4 32 42" : "0 0 48 48"} className={cn("shrink-0", className)} aria-hidden>
      {!compact && (
        <g stroke="#0b3d2c" strokeWidth="1.8" strokeLinejoin="round">
          <path d="M5 15.5 17 11.5v29L5 44.5z" fill="#e4f5ed" />
          <path d="M17 11.5 31 15.5v29l-14-4z" fill="#c6eadb" />
          <path d="M31 15.5 43 11.5v29L31 44.5z" fill="#e4f5ed" />
        </g>
      )}
      <path d="M24 43.5C20.6 38.7 11 30 11 19.6a13 13 0 0 1 26 0C37 30 27.4 38.7 24 43.5z" fill="#fff" />
      <path d="M24 41.2C20.9 36.8 12.8 29.1 12.8 19.6a11.2 11.2 0 0 1 22.4 0c0 9.5-8.1 17.2-11.2 21.6z" fill="#0f8f63" stroke="#0b3d2c" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M15.2 17.4a9 9 0 0 1 7-6.6c-3.6 1.6-5.6 4-6.2 7.4z" fill="#fff" opacity=".35" />
      <circle cx="24" cy="19.6" r="7.4" fill="#fff" />
      <path fillRule="evenodd" fill="#0b3d2c" d="M20.6 24.4V14.8h3.9c2.2 0 3.6 1.25 3.6 3.2s-1.4 3.2-3.6 3.2h-1.3v3.2zm2.6-5.3h1.1c.9 0 1.4-.4 1.4-1.1s-.5-1.1-1.4-1.1h-1.1z" />
    </svg>
  );
}
