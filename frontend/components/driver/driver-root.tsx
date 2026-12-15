"use client";
import { useEffect } from "react";
import { SessionProvider } from "@/driver/hooks/session";
import { startOwnerLink } from "@/driver/services";
import { DriverShell } from "./shell";

export function DriverRoot({ children }: { children: React.ReactNode }) {
  // Mock mode: keep spaces and bookings in step with the host workspace (no-op in shared mode).
  useEffect(() => startOwnerLink(), []);
  return (
    <SessionProvider>
      <DriverShell>{children}</DriverShell>
    </SessionProvider>
  );
}
