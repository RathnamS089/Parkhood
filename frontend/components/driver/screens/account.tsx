"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { AnimatePresence, motion } from "framer-motion";
import { Bell, BellOff, Bookmark, Car, ChevronRight, CircleHelp, Gift, Home, LogOut, Mail, Monitor, Moon, RotateCcw, Settings, Sun, User, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { APP_MODE, isMockMode } from "@shared/driver/config";
import { useSession } from "@/driver/hooks/session";
import { useAsync } from "@/driver/hooks/use-async";
import { fmtDateTime } from "@shared/driver/lib/time";
import { indianPhone } from "@/driver/schemas";
import { authService, errorMessage, notificationService, parkingService, resetMockStore, rewardsService } from "@/driver/services";
import type { NotificationPrefs } from "@shared/driver/types";
import { cn } from "@/lib/utils";
import { ParkingCard, ParkingCardSkeleton } from "../parking-card";
import { AppHeader, Page } from "../shell";
import { Button, Card, EmptyState, ErrorState, Field, Input, MockBadge, Sheet, Skeleton, Toggle } from "../ui";

/* Saved ----------------------------------------------------------------- */
export function SavedScreen() {
  const q = useAsync(() => parkingService.saved(), []);
  async function unsave(id: string) {
    const prev = q.data ?? [];
    q.setData(prev.filter((p) => p.id !== id));
    try { await parkingService.setSaved(id, false); toast.success("Removed from saved"); } catch (e) { q.setData(prev); toast.error(errorMessage(e)); }
  }
  return (
    <div>
      <AppHeader title="Saved parking" />
      <Page wide className="pt-3">
        {q.error ? <ErrorState message={q.error} onRetry={() => q.reload()} /> : q.loading ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <ParkingCardSkeleton key={i} />)}</div>
        ) : !q.data?.length ? (
          <EmptyState icon={<Bookmark />} title="Nothing saved yet" description="Tap the heart on a parking space to keep it here." action={<Button asChild><Link href="/">Explore parking</Link></Button>} />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <AnimatePresence>{q.data.map((p) => <motion.li key={p.id} layout exit={{ opacity: 0, scale: 0.96 }}><ParkingCard p={p} href={`/parking/${p.id}`} saved onToggleSave={() => unsave(p.id)} /></motion.li>)}</AnimatePresence>
          </ul>
        )}
      </Page>
    </div>
  );
}

/* Notifications --------------------------------------------------------- */
export function NotificationsScreen() {
  const router = useRouter();
  const q = useAsync(() => notificationService.list(), []);
  async function open(id: string, href: string | null) {
    await notificationService.markRead(id).catch(() => {});
    if (href) router.push(href); else q.reload(true);
  }
  async function readAll() {
    await notificationService.markAllRead();
    q.reload(true);
    toast.success("All caught up");
  }
  const unread = q.data?.filter((n) => !n.read_at).length ?? 0;
  return (
    <div>
      <AppHeader title="Notifications" back="/profile" actions={unread > 0 ? <Button size="sm" variant="ghost" onClick={readAll}>Mark all read</Button> : undefined} />
      <Page className="pt-3">
        {q.error ? <ErrorState message={q.error} onRetry={() => q.reload()} /> : q.loading ? [0, 1, 2].map((i) => <Skeleton key={i} className="mb-2 h-16" />) : !q.data?.length ? (
          <EmptyState icon={<BellOff />} title="No notifications" description="Booking updates and reminders show up here." />
        ) : (
          <Card className="divide-y divide-border">
            {q.data.map((n) => (
              <button key={n.id} type="button" onClick={() => open(n.id, n.href)} className="flex w-full items-start gap-3 p-4 text-left hover:bg-muted/50">
                <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read_at ? "bg-transparent" : "bg-accent")} aria-label={n.read_at ? undefined : "Unread"} />
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-sm", !n.read_at && "font-semibold")}>{n.title}</span>
                  <span className="block text-sm text-muted-foreground">{n.body}</span>
                  <span className="mt-1 block text-xs text-muted-foreground">{fmtDateTime(n.created_at)}</span>
                </span>
                {n.href && <ChevronRight className="mt-1 size-4 text-muted-foreground" />}
              </button>
            ))}
          </Card>
        )}
      </Page>
    </div>
  );
}

/* Profile ---------------------------------------------------------------- */
const profileSchema = z.object({ full_name: z.string().trim().min(2, "Enter your name.").max(80), phone: indianPhone });

export function ProfileScreen() {
  const router = useRouter();
  const { session } = useSession();
  const [edit, setEdit] = useState(false);
  const u = session!.user;
  const form = useForm<z.input<typeof profileSchema>, unknown, z.output<typeof profileSchema>>({ resolver: zodResolver(profileSchema), values: { full_name: u.full_name ?? "", phone: u.phone ?? "" } });
  const save = form.handleSubmit(async (v) => {
    try { await authService.updateProfile(v); toast.success("Profile updated"); setEdit(false); } catch (e) { toast.error(errorMessage(e)); }
  });
  async function signOut() {
    await authService.signOut();
    toast.success("Signed out");
    router.replace("/login");
    router.refresh();
  }
  const links = [
    { href: "/vehicles", label: "My vehicles", Icon: Car },
    { href: "/saved", label: "Saved parking", Icon: Bookmark },
    ...(rewardsService.enabled ? [{ href: "/rewards", label: "Rewards and ParkFee cash", Icon: Gift }] : []),
    { href: "/notifications", label: "Notifications", Icon: Bell },
    { href: "/settings", label: "Settings", Icon: Settings },
    { href: "/help", label: "Help and support", Icon: CircleHelp },
    ...(u.roles?.includes("admin") ? [{ href: "/admin", label: "Admin", Icon: ShieldCheck }] : []),
  ];
  return (
    <div>
      <AppHeader title="Profile" />
      <Page className="space-y-4 pt-3">
        <Card className="flex items-center gap-4 p-4">
          <span className="flex size-14 items-center justify-center rounded-full bg-primary text-xl font-semibold text-primary-foreground">{u.full_name?.[0]?.toUpperCase() ?? <User />}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-lg font-semibold">{u.full_name ?? "Driver"}</p>
            <p className="truncate text-sm text-muted-foreground">{u.email}</p>
            <p className="text-sm text-muted-foreground">{u.phone ?? "No phone added"}</p>
          </div>
          <Button size="sm" variant="outline" onClick={() => setEdit(true)}>Edit</Button>
        </Card>
        {isMockMode && <div className="flex items-center gap-2 px-1 text-xs text-muted-foreground"><MockBadge>Mock account</MockBadge>Stored in this browser only.</div>}
        <Link href="/host" className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 transition-colors hover:bg-muted/50">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent text-accent-foreground"><Home className="size-5" /></span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">Switch to hosting</span>
            <span className="block text-sm text-muted-foreground">Rent out your parking, answer requests, see earnings</span>
          </span>
          <ChevronRight className="size-4 text-muted-foreground" />
        </Link>
        <Card className="divide-y divide-border">
          {links.map(({ href, label, Icon }) => (
            <Link key={href} href={href} className="flex items-center gap-3 p-4 hover:bg-muted/50"><Icon className="size-5 text-muted-foreground" /><span className="flex-1 font-medium">{label}</span><ChevronRight className="size-4 text-muted-foreground" /></Link>
          ))}
        </Card>
        <Button variant="outline" block onClick={signOut}><LogOut />Sign out</Button>
      </Page>
      <Sheet open={edit} onOpenChange={setEdit} title="Edit profile" footer={<Button block size="lg" loading={form.formState.isSubmitting} onClick={save}>Save</Button>}>
        <form onSubmit={save} className="space-y-4">
          <Field label="Full name" htmlFor="pf-name" error={form.formState.errors.full_name?.message}><Input id="pf-name" autoComplete="name" {...form.register("full_name")} /></Field>
          <Field label="Mobile number" htmlFor="pf-phone" error={form.formState.errors.phone?.message}><Input id="pf-phone" type="tel" autoComplete="tel" inputMode="tel" {...form.register("phone")} /></Field>
        </form>
      </Sheet>
    </div>
  );
}

/* Settings --------------------------------------------------------------- */
export function SettingsScreen() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs local state from loaded data / props
  useEffect(() => setMounted(true), []);
  const prefs = useAsync(() => notificationService.getPrefs(), []);
  const [pwOpen, setPwOpen] = useState(false);
  async function setPref(k: keyof NotificationPrefs, v: boolean) {
    if (!prefs.data) return;
    const next = { ...prefs.data, [k]: v };
    prefs.setData(next);
    try { await notificationService.setPrefs(next); } catch (e) { toast.error(errorMessage(e)); prefs.reload(true); }
  }
  async function enablePush() {
    if (!("Notification" in window)) return toast.error("This browser doesn't support notifications.");
    const r = await Notification.requestPermission();
    if (r === "granted") { await setPref("push", true); toast.success("Notifications on"); } else toast.info("Notifications are blocked. Enable them in your browser's site settings.");
  }
  return (
    <div>
      <AppHeader title="Settings" back="/profile" />
      <Page className="space-y-6 pt-3">
        <section className="space-y-2">
          <h2 className="text-sm font-medium text-muted-foreground">Appearance</h2>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Theme">
            {([["light", "Light", Sun], ["dark", "Dark", Moon], ["system", "System", Monitor]] as const).map(([v, l, Icon]) => (
              <button key={v} type="button" role="radio" aria-checked={mounted && theme === v} onClick={() => setTheme(v)} className={cn("flex flex-col items-center gap-1.5 rounded-xl border p-3 text-sm font-medium", mounted && theme === v ? "border-primary bg-accent-soft text-accent-text" : "border-border bg-card hover:bg-muted")}>
                <Icon className="size-5" />{l}
              </button>
            ))}
          </div>
        </section>
        <section className="space-y-2">
          <h2 className="text-sm font-medium text-muted-foreground">Notifications</h2>
          <Card className="divide-y divide-border px-4">
            {prefs.loading ? <Skeleton className="my-4 h-32" /> : prefs.data && (
              <>
                <Toggle id="pref-push" label="Push notifications" description="Booking updates and reminders on this device" checked={prefs.data.push} onChange={(v) => (v ? enablePush() : setPref("push", false))} />
                <Toggle id="pref-email" label="Email" description="Receipts and booking confirmations" checked={prefs.data.email} onChange={(v) => setPref("email", v)} />
                <Toggle id="pref-sms" label="SMS" description="Only for time-critical alerts" checked={prefs.data.sms} onChange={(v) => setPref("sms", v)} />
                <Toggle id="pref-rem" label="Departure reminders" description="15 minutes before your time ends" checked={prefs.data.reminders} onChange={(v) => setPref("reminders", v)} />
                <Toggle id="pref-mkt" label="Offers and news" checked={prefs.data.marketing} onChange={(v) => setPref("marketing", v)} />
              </>
            )}
          </Card>
        </section>
        <section className="space-y-2">
          <h2 className="text-sm font-medium text-muted-foreground">Account</h2>
          <Card className="divide-y divide-border">
            <button type="button" onClick={() => setPwOpen(true)} className="flex w-full items-center gap-3 p-4 text-left hover:bg-muted/50"><Mail className="size-5 text-muted-foreground" /><span className="flex-1 font-medium">Change password</span><ChevronRight className="size-4 text-muted-foreground" /></button>
            <Link href="/legal/privacy" className="flex items-center gap-3 p-4 hover:bg-muted/50"><span className="flex-1 font-medium">Privacy policy</span><ChevronRight className="size-4 text-muted-foreground" /></Link>
            <Link href="/legal/terms" className="flex items-center gap-3 p-4 hover:bg-muted/50"><span className="flex-1 font-medium">Terms of service</span><ChevronRight className="size-4 text-muted-foreground" /></Link>
          </Card>
        </section>
        <section className="space-y-2">
          <h2 className="text-sm font-medium text-muted-foreground">Developer</h2>
          <Card className="space-y-3 p-4 text-sm">
            <p>App mode: <strong>{APP_MODE}</strong>{isMockMode && <MockBadge className="ml-2">Mock</MockBadge>}</p>
            {isMockMode && <Button size="sm" variant="outline" onClick={() => { resetMockStore(); toast.success("Mock data reset"); window.location.href = "/login"; }}><RotateCcw />Reset mock data</Button>}
          </Card>
        </section>
      </Page>
      <ChangePasswordSheet open={pwOpen} onOpenChange={setPwOpen} />
    </div>
  );
}

function ChangePasswordSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      const { resetSchema } = await import("@/driver/schemas");
      const r = resetSchema.safeParse({ password: pw, confirm: pw });
      if (!r.success) throw new Error(r.error.issues[0].message);
      await authService.updatePassword(pw);
      toast.success("Password changed");
      setPw(""); onOpenChange(false);
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  }
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Change password" footer={<Button block loading={busy} onClick={save}>Save password</Button>}>
      <Field label="New password" htmlFor="new-pw" hint="10+ characters with upper and lower case letters and a number."><Input id="new-pw" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
    </Sheet>
  );
}

/* Help -------------------------------------------------------------------- */
const FAQ = [
  ["How do I find the exact address?", "It appears in your booking once it's confirmed, with an entrance photo and access steps. Before that we only show the neighbourhood, to protect owners' privacy."],
  ["When can I check in?", "From 30 minutes before your arrival time. Depending on the space you show a 6-digit code, a QR code, or check yourself in."],
  ["What if I need more time?", "Open your active parking and tap Extend. We check the space is free first, then you pay only for the extra time."],
  ["What if I stay longer than booked?", "There's a 10-minute grace period. After that, overstay is charged per 30 minutes at 1.5× the hourly rate."],
  ["How do cancellations work?", "Each space shows its policy (flexible, moderate or strict) before you pay. Refunds go back to your original payment method."],
  ["Is my car insured while parked?", "Parking is at your own risk, as in any private parking. Report any problem from the booking and we'll help."],
];

export function HelpScreen() {
  return (
    <div>
      <AppHeader title="Help and support" back="/profile" />
      <Page className="space-y-4 pt-3">
        <Card className="divide-y divide-border">
          {FAQ.map(([q, a]) => (
            <details key={q} className="group p-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-medium">{q}<ChevronRight className="size-4 shrink-0 transition-transform group-open:rotate-90" /></summary>
              <p className="mt-2 text-sm text-muted-foreground">{a}</p>
            </details>
          ))}
        </Card>
        <Card className="space-y-2 p-4 text-sm">
          <p className="font-medium">Still need help?</p>
          <p className="text-muted-foreground">For a problem with a booking, open it and tap <strong>Report an issue</strong>, so we see the details. In an emergency call 112.</p>
          <Button asChild variant="outline" size="sm"><a href={`mailto:${process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? "support@parkfee.in"}`}><Mail />Email support</a></Button>
        </Card>
      </Page>
    </div>
  );
}
