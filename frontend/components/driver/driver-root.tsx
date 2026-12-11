"use client";
import { SessionProvider } from "@/driver/hooks/session";
import { DriverShell } from "./shell";

export function DriverRoot({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <DriverShell>{children}</DriverShell>
    </SessionProvider>
  );
}
