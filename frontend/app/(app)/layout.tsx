import Link from "next/link";
import { APP_MODE } from "@shared/driver/config";
import { supabaseConfigured } from "@shared/lib/env";
import { AppShell } from "@/components/layout/app-shell";
import { requireOnboarded } from "@backend/lib/auth";
import { createClient } from "@backend/lib/supabase/server";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  // Host and admin screens run on the shared Supabase backend only.
  if (APP_MODE !== "shared" || !supabaseConfigured) {
    return (
      <main id="main" className="mx-auto max-w-lg space-y-4 px-5 py-16 text-center">
        <h1 className="font-display text-4xl font-extrabold">Hosting needs the shared backend</h1>
        <p className="text-muted-foreground">The app is in mock mode. Set <code>NEXT_PUBLIC_APP_MODE=shared</code> and the Supabase keys to use host and admin screens.</p>
        <Link href="/" className="pf-underline font-semibold">Back to the driver app</Link>
      </main>
    );
  }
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
