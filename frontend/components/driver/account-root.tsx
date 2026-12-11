"use client";
import { SessionProvider } from "@/driver/hooks/session";

export function AccountRoot({ children }: { children: React.ReactNode }) {
  return <SessionProvider><div className="pf-app flex min-h-dvh flex-col">{children}</div></SessionProvider>;
}
