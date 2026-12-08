import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { requireOnboarded } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { HostRow, NotificationPreferences } from "@/types/db";
import { SettingsClient } from "./settings-client";

export const metadata: Metadata = { title: "Settings" };

const DEFAULT_PREFS: Omit<NotificationPreferences, "user_id"> = {
  push_enabled: true, email_enabled: true, sms_enabled: false, booking_alerts: true, payment_alerts: true, marketing: false, reminder_minutes: [30, 1440],
};

export default async function SettingsPage() {
  const s = await requireOnboarded();
  const supabase = await createClient();
  const [{ data: prefs }, { data: host }, { data: identities }] = await Promise.all([
    supabase.from("notification_preferences").select("*").maybeSingle(),
    supabase.from("hosts").select("*").maybeSingle(),
    supabase.auth.getUserIdentities(),
  ]);
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Settings" />
      <SettingsClient
        profile={s.profile}
        email={s.email}
        providers={(identities?.identities ?? []).map((i) => i.provider)}
        prefs={{ ...DEFAULT_PREFS, ...(prefs ?? {}) }}
        host={(host as HostRow | null) ?? null}
      />
    </div>
  );
}
