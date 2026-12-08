import type { Metadata } from "next";
import { Bell } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/ui/misc";
import { requireOnboarded } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { NotificationList } from "./notification-list";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  await requireOnboarded();
  const supabase = await createClient();
  const { data } = await supabase.from("notifications").select("id, title, body, link, read_at, created_at").order("created_at", { ascending: false }).limit(100);
  return (
    <>
      <PageHeader title="Notifications" />
      {!data?.length ? (
        <EmptyState icon={<Bell />} title="You're all caught up" description="Booking confirmations, reminders and host messages will appear here." />
      ) : (
        <NotificationList items={data} />
      )}
    </>
  );
}
