"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { getBrowserClient } from "@/lib/supabase/client";
import { phoneSchema } from "@/lib/validation";
import { checkPassword } from "@/lib/password";
import { PasswordField } from "@/components/auth/password-field";
import type { HostRow, NotificationPreferences, Profile } from "@/types/db";

type Prefs = Omit<NotificationPreferences, "user_id">;
const REMINDER_OPTIONS = [
  [15, "15 minutes before"],
  [30, "30 minutes before"],
  [60, "1 hour before"],
  [1440, "1 day before"],
] as const;

async function send(url: string, method: string, body: unknown) {
  const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error?.message ?? "Request failed");
  return json;
}

type PermState = PermissionState | "unsupported" | "unknown";
function usePermission(name: "geolocation" | "notifications"): PermState {
  const [state, setState] = useState<PermState>("unknown");
  useEffect(() => {
    if (!("permissions" in navigator)) {
      queueMicrotask(() => setState("unsupported"));
      return;
    }
    let status: PermissionStatus | undefined;
    navigator.permissions.query({ name: name as PermissionName }).then((s) => {
      status = s;
      setState(s.state);
      s.onchange = () => setState(s.state);
    }).catch(() => setState("unsupported"));
    return () => { if (status) status.onchange = null; };
  }, [name]);
  return state;
}

function PermissionRow({ label, state, onRequest }: { label: string; state: PermState; onRequest?: () => void }) {
  const tone = state === "granted" ? "success" : state === "denied" ? "danger" : "neutral";
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-sm">{label}</span>
        <Badge tone={tone}>{state === "prompt" ? "Not asked yet" : state === "unknown" ? "Checking…" : state}</Badge>
      </div>
      {state === "prompt" && onRequest && <Button size="sm" variant="outline" onClick={onRequest}>Allow</Button>}
      {state === "denied" && (
        <p className="text-xs text-muted-foreground">
          Blocked in your browser. The app can't ask again. To turn it on, open your browser's site settings for this page
          (the icon left of the address bar) or your phone's Settings → Apps → your browser → Permissions.
        </p>
      )}
    </div>
  );
}

export function SettingsClient({ profile, email, providers, prefs: initialPrefs, host: initialHost }: {
  profile: Profile; email: string | null; providers: string[]; prefs: Prefs; host: HostRow | null;
}) {
  const router = useRouter();
  const [prefs, setPrefs] = useState(initialPrefs);
  const [host, setHost] = useState(initialHost);
  const [saving, setSaving] = useState<string | null>(null);
  const [visibility, setVisibility] = useState(profile.profile_visibility);
  const [pwKey, setPwKey] = useState(0);
  const geo = usePermission("geolocation");
  const notif = usePermission("notifications");

  async function saveAccount(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const phone = phoneSchema.safeParse(fd.get("phone"));
    if (!phone.success) return toast.error(phone.error.issues[0].message);
    setSaving("account");
    try {
      await send("/api/me", "PATCH", { full_name: fd.get("full_name"), phone: phone.data });
      toast.success("Saved");
      router.refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(null);
    }
  }

  async function changePassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const password = String(new FormData(form).get("password") ?? "");
    const pw = checkPassword(password, { email, name: profile.full_name });
    if (!pw.ok) return toast.error(pw.message ?? "Choose a stronger password");
    setSaving("password");
    const { error } = await getBrowserClient().auth.updateUser({ password });
    setSaving(null);
    if (error) return toast.error(error.message);
    form.reset();
    setPwKey((k) => k + 1);
    toast.success("Password changed");
  }

  async function savePrefs(next: Prefs) {
    const prev = prefs;
    setPrefs(next);
    try {
      await send("/api/settings/notifications", "PUT", next);
    } catch (err) {
      setPrefs(prev);
      toast.error((err as Error).message);
    }
  }

  async function saveHost(patch: Partial<HostRow>) {
    if (!host) return;
    const prev = host;
    setHost({ ...host, ...patch });
    try {
      await send("/api/host/preferences", "PATCH", patch);
    } catch (err) {
      setHost(prev);
      toast.error((err as Error).message);
    }
  }

  async function saveVisibility(v: Profile["profile_visibility"]) {
    setVisibility(v);
    try {
      await send("/api/me", "PATCH", { profile_visibility: v });
    } catch (err) {
      setVisibility(profile.profile_visibility);
      toast.error((err as Error).message);
    }
  }

  async function deleteAccount() {
    const typed = window.prompt("This permanently deletes your ParkFee account. Type DELETE to confirm.");
    if (typed !== "DELETE") return;
    setSaving("delete");
    try {
      await send("/api/account", "DELETE", { confirm: "DELETE" });
      toast.success("Your account has been deleted");
      router.replace("/");
      router.refresh();
    } catch (err) {
      toast.error((err as Error).message);
      setSaving(null);
    }
  }

  const toggle = (key: keyof Prefs, label: string, desc?: string) => (
    <div className="flex items-center justify-between gap-4 py-2">
      <div>
        <p className="text-sm" id={`pref-${key}`}>{label}</p>
        {desc && <p className="text-xs text-muted-foreground">{desc}</p>}
      </div>
      <Switch aria-labelledby={`pref-${key}`} checked={prefs[key] as boolean} onCheckedChange={(v) => savePrefs({ ...prefs, [key]: v })} />
    </div>
  );

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader><CardTitle>Appearance</CardTitle><CardDescription>Saved to your account.</CardDescription></CardHeader>
        <CardContent><ThemeToggle persist showLabels /></CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Account</CardTitle></CardHeader>
        <CardContent className="space-y-6">
          <form onSubmit={saveAccount} className="space-y-4">
            <Field label="Full name" htmlFor="full_name"><Input id="full_name" name="full_name" defaultValue={profile.full_name ?? ""} /></Field>
            <Field label="Mobile number" htmlFor="phone"><Input id="phone" name="phone" type="tel" defaultValue={profile.phone?.replace("+91", "") ?? ""} /></Field>
            <Field label="Email" htmlFor="email" hint="Contact support to change your sign-in email.">
              <Input id="email" value={email ?? "—"} readOnly disabled />
            </Field>
            <Button type="submit" loading={saving === "account"}>Save changes</Button>
          </form>
          <div>
            <p className="mb-2 text-sm font-medium">Connected sign-in methods</p>
            <div className="flex flex-wrap gap-2">
              {providers.length ? providers.map((p) => <Badge key={p}>{p === "email" ? "Email + password" : p}</Badge>) : <Badge>Email</Badge>}
            </div>
          </div>
          <form onSubmit={changePassword} className="space-y-3">
            <PasswordField key={pwKey} label="New password" context={{ email, name: profile.full_name }} />
            <Button type="submit" variant="outline" loading={saving === "password"}>Change password</Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Notifications</CardTitle></CardHeader>
        <CardContent className="divide-y">
          {toggle("push_enabled", "Push notifications")}
          {toggle("email_enabled", "Email")}
          {toggle("sms_enabled", "SMS", "Only for critical booking updates, when SMS is configured.")}
          {toggle("booking_alerts", "Booking alerts")}
          {toggle("payment_alerts", "Payment alerts")}
          {toggle("marketing", "Offers and product news")}
          <fieldset className="py-3">
            <legend className="mb-2 text-sm">Remind me before parking starts</legend>
            <div className="flex flex-wrap gap-2">
              {REMINDER_OPTIONS.map(([mins, label]) => {
                const on = prefs.reminder_minutes.includes(mins);
                return (
                  <button key={mins} type="button" aria-pressed={on}
                    onClick={() => savePrefs({ ...prefs, reminder_minutes: on ? prefs.reminder_minutes.filter((m) => m !== mins) : [...prefs.reminder_minutes, mins].sort((a, b) => a - b) })}
                    className={`rounded-full border-2 px-3 py-1.5 text-sm font-medium cursor-pointer ${on ? "border-foreground bg-primary text-primary-foreground" : "border-input text-muted-foreground"}`}>
                    {label}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <div className="pt-3">
            <PermissionRow label="Browser notification permission" state={notif}
              onRequest={() => Notification.requestPermission().then(() => router.refresh())} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Privacy</CardTitle></CardHeader>
        <CardContent className="space-y-5">
          <Field label="Who can see your profile" htmlFor="visibility">
            <Select id="visibility" value={visibility} onChange={(e) => saveVisibility(e.target.value as Profile["profile_visibility"])}>
              <option value="bookings_only">Only people I have a booking with</option>
              <option value="public">Anyone on ParkFee (first name and photo)</option>
            </Select>
          </Field>
          <PermissionRow label="Location permission" state={geo}
            onRequest={() => navigator.geolocation.getCurrentPosition(() => toast.success("Location allowed"), () => toast.info("Location not shared. You can still search by address."))} />
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline"><a href="/api/account/export"><Download /> Download my data</a></Button>
          </div>
        </CardContent>
      </Card>

      {host && (
        <Card>
          <CardHeader><CardTitle>Host preferences</CardTitle><CardDescription>Defaults for new listings.</CardDescription></CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm" id="auto-accept">Instant booking (accept automatically)</span>
              <Switch aria-labelledby="auto-accept" checked={host.auto_accept} onCheckedChange={(v) => saveHost({ auto_accept: v })} />
            </div>
            <div className="flex items-center justify-between">
              <div>
                <span className="text-sm" id="vacation">Vacation mode</span>
                <p className="text-xs text-muted-foreground">Hides your listings from new searches. Existing bookings stay valid.</p>
              </div>
              <Switch aria-labelledby="vacation" checked={host.vacation_mode} onCheckedChange={(v) => saveHost({ vacation_mode: v })} />
            </div>
            <Field label="Default cancellation policy" htmlFor="cancel-policy">
              <Select id="cancel-policy" value={host.default_cancellation_policy}
                onChange={(e) => saveHost({ default_cancellation_policy: e.target.value as HostRow["default_cancellation_policy"] })}>
                <option value="flexible">Flexible: full refund up to 1 hour before</option>
                <option value="moderate">Moderate: full refund up to 6 hours before</option>
                <option value="strict">Strict: 50% refund up to 24 hours before</option>
              </Select>
            </Field>
          </CardContent>
        </Card>
      )}

      <Card className="border-destructive/40">
        <CardHeader>
          <CardTitle>Delete account</CardTitle>
          <CardDescription>Removes your profile, vehicles and listings. Payment records are kept as required by law, without your name.</CardDescription>
        </CardHeader>
        <CardContent><Button variant="destructive" onClick={deleteAccount} loading={saving === "delete"}>Delete my account</Button></CardContent>
      </Card>
    </div>
  );
}
