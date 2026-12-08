import { AppShell } from "@/components/layout/app-shell";
import { requireOnboarded } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const s = await requireOnboarded();
  const supabase = await createClient();
  const { count } = await supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null);
  const isHost = s.roles.includes("host");
  return (
    <AppShell mode={isHost ? s.profile.active_mode : "driver"} isHost={isHost} isAdmin={s.roles.includes("admin")} unread={count ?? 0}>
      {children}
    </AppShell>
  );
}
