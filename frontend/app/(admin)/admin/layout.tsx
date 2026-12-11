import type { Metadata } from "next";
import { AdminRoot } from "@/components/admin/admin-shell";

export const metadata: Metadata = { title: { default: "Admin", template: "%s · ParkFee admin" }, robots: { index: false } };

/**
 * The admin space: a third role next to driver and host. The shell only
 * decides what to render; in shared mode every /api/admin route checks the
 * admin role on the server and RLS checks it again.
 */
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return <AdminRoot>{children}</AdminRoot>;
}
