import { notFound } from "next/navigation";

const screens = new Set(["dashboard", "login", "register", "forgot-password", "reset-password", "onboarding",
  "parking", "schedule", "revenue", "transactions", "payouts", "notifications", "profile", "settings"]);

export default async function OwnerPage({ params }: { params: Promise<{ owner: string[] }> }) {
  const [section, id, action, rest] = (await params).owner;
  if (!id && screens.has(section)) return null;
  if (!rest && section === "parking" && (id === "new" ? !action : id && (!action || ["edit", "availability"].includes(action)))) return null;
  if (!rest && section === "bookings" && id && (!action || ["check-in", "cancel"].includes(action))) return null;
  notFound();
}
