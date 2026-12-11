"use client";
import { useEffect, useState } from "react";
import { countdown, serverNow } from "@shared/driver/lib/time";

/** Ticks every second from server-provided timestamps (see syncServerClock). */
export function useCountdown(endsAt: string | null | undefined) {
  const [now, setNow] = useState(() => serverNow());
  useEffect(() => {
    const t = setInterval(() => setNow(serverNow()), 1000);
    const vis = () => setNow(serverNow());
    document.addEventListener("visibilitychange", vis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", vis); };
  }, []);
  return endsAt ? { ...countdown(endsAt, now), now } : null;
}
