import type { Metadata } from "next";
import { notFound } from "next/navigation";

/**
 * Every /host screen is drawn by the host shell (components/host/workspace),
 * which reads the path itself; this page only turns unknown paths into a 404
 * and names the tab.
 */
const TITLES: Record<string, string> = {
  schedule: "Schedule", parking: "My parking", bookings: "Booking", revenue: "Earnings", transactions: "Transactions",
  payouts: "Payouts", notifications: "Notifications", profile: "Host profile", onboarding: "Host onboarding", settings: "Settings",
};
const ID = /^[\w-]{1,64}$/;

function known(path: string[]) {
  const [section, id, action, ...rest] = path;
  if (!section) return true;
  if (rest.length || !(section in TITLES)) return false;
  if (section === "parking") return !id || (ID.test(id) && (!action || (id !== "new" && ["edit", "availability"].includes(action))));
  if (section === "bookings") return Boolean(id && ID.test(id)) && (!action || ["check-in", "cancel"].includes(action));
  return !id;
}

export async function generateMetadata({ params }: PageProps<"/host/[[...path]]">): Promise<Metadata> {
  const { path = [] } = await params;
  const section = path[0];
  if (!section) return { title: "Dashboard" };
  if (section === "parking" && path[1] === "new") return { title: "New space" };
  return { title: TITLES[section] ?? "Hosting" };
}

export default async function HostPage({ params }: PageProps<"/host/[[...path]]">) {
  const { path = [] } = await params;
  if (!known(path)) notFound();
  return null;
}
