import type { Metadata } from "next";
import { HostRoot } from "@/components/host/workspace/host-shell";

export const metadata: Metadata = { title: { default: "Hosting", template: "%s · ParkFee hosting" }, robots: { index: false } };

/**
 * Host mode: the same app, account and login as driving, switched with the
 * Driver / Host control. The shell is a client workspace on /api/owner (shared
 * mode) or this browser's demo data (mock mode); in shared mode every
 * /api/owner route checks the host role and ownership on the server again.
 */
export default function HostLayout({ children }: LayoutProps<"/host">) {
  return <HostRoot>{children}</HostRoot>;
}
