"use client";
/**
 * Host mode (/host): the same account and login as the driver side, switched
 * with the Driver / Host control. Signed-in accounts that don't host yet get
 * the "Start hosting" step; hosts get the workspace (dashboard, schedule,
 * spaces, earnings, notifications, profile, settings).
 */
import "./host.css";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { Bell, CalendarDays, CircleParking, LayoutGrid, LogOut, Settings2, UserRound, Wallet } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { initials, type Workspace } from "@shared/owner/domain";
import { SessionProvider, useSession } from "@/driver/hooks/session";
import { authService } from "@/driver/services";
import { hostAccount, isMock, notificationService, ownerService, type HostAccess } from "@/host/services";
import { AppLogo } from "@/components/driver/brand";
import { MockBadge } from "@/components/driver/ui";
import { ModeSwitch } from "@/components/layout/mode-switch";
import { cn } from "@/lib/utils";
import { Notifications, OwnerProfile, Settings, StartHosting } from "./account";
import { Dashboard, type Run } from "./dashboard";
import { Payouts, Revenue, Transactions } from "./earnings";
import { ListingAvailability, ListingDetails, ListingWizard, ParkingIndex } from "./parking";
import { BookingDetails, CancelBooking, CheckIn, Schedule } from "./schedule";
import { Button, ButtonLink, EmptyState, InlineMessage, Skeleton } from "./ui";

const PRIMARY = [
  { href: "/host", label: "Dashboard", short: "Dashboard", Icon: LayoutGrid },
  { href: "/host/schedule", label: "Schedule", short: "Schedule", Icon: CalendarDays },
  { href: "/host/parking", label: "My parking", short: "Parking", Icon: CircleParking },
  { href: "/host/revenue", label: "Earnings", short: "Earnings", Icon: Wallet },
] as const;
const SECONDARY = [
  { href: "/host/notifications", label: "Notifications", Icon: Bell },
  { href: "/host/profile", label: "Host profile", Icon: UserRound },
  { href: "/host/settings", label: "Settings", Icon: Settings2 },
] as const;
const PHONE = [...PRIMARY, { href: "/host/profile", label: "Profile", short: "Profile", Icon: UserRound }] as const;

function navActive(href: string, path: string) {
  if (href === "/host") return path === "/host";
  if (path === href || path.startsWith(href + "/")) return true;
  return href === "/host/schedule" && path.startsWith("/host/bookings/")
    || href === "/host/revenue" && ["/host/transactions", "/host/payouts"].includes(path)
    || href === "/host/profile" && ["/host/settings", "/host/onboarding"].includes(path);
}

export function HostRoot({ children }: { children: ReactNode }) {
  return (
    <SessionProvider>
      <HostShell>{children}</HostShell>
    </SessionProvider>
  );
}

function HostShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const reducedMotion = useReducedMotion();
  const { session, loading } = useSession();
  const [, section = "dashboard", id, action] = pathname.split("/").filter(Boolean);
  const [access, setAccess] = useState<HostAccess>();
  const [data, setData] = useState<Workspace | null>();
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const generation = useRef(0);
  const userId = session?.user.id;

  const refresh = useCallback(async () => {
    const current = ++generation.current;
    try {
      const who = await hostAccount.check();
      const workspace = who.signedIn && who.host && !who.suspended ? await ownerService.load() : null;
      if (workspace && who.signedIn && workspace.owner.id !== who.userId) throw new Error("This host workspace belongs to another account. Sign in again.");
      if (current === generation.current) {
        setLoadError("");
        setAccess(who);
        setData(workspace);
      }
    } catch (issue) {
      if (current === generation.current) { setLoadError((issue as Error).message || "Your host workspace couldn't be loaded."); setData(null); }
      throw issue;
    }
  }, []);

  // Load again whenever the signed-in account changes (sign out, or another account in another tab).
  useEffect(() => {
    if (loading) return;
    if (!userId) { router.replace(`/login?next=${encodeURIComponent(pathname)}`); return; }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the signed-in account's workspace
    void refresh().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the path is only read for the sign-in redirect
  }, [loading, userId, refresh, router]);

  const ownerId = data?.owner.id;
  useEffect(() => {
    if (ownerId) return notificationService.subscribe(ownerId, () => { void refresh().catch(() => {}); });
  }, [ownerId, refresh]);

  const run: Run = async (operation, success) => {
    if (lock.current) return false;
    lock.current = true; setBusy(true);
    try {
      await operation();
      await refresh();
      if (success) toast.success(success);
      return true;
    } catch (issue) {
      toast.error((issue as Error).message || "Something went wrong. Try again.");
      return false;
    } finally { lock.current = false; setBusy(false); }
  };

  async function signOut() {
    if (busy) return;
    await authService.signOut();
    router.replace("/login?next=/host");
  }

  const unread = data?.notifications.filter(item => !item.read).length ?? 0;
  const name = data?.owner.name || session?.user.full_name || session?.user.email || "Host";

  let content: ReactNode = children;
  if (loadError) {
    content = <div className="card detail-card">
      <InlineMessage type="error">{loadError}</InlineMessage>
      <div className="button-row"><Button onClick={() => { void refresh().catch(() => {}); }}>Try again</Button><ButtonLink href="/" variant="secondary">Back to driving</ButtonLink></div>
    </div>;
  } else if (!access || data === undefined) {
    content = <Skeleton />;
  } else if (access.signedIn && access.suspended) {
    content = <div className="card"><EmptyState title="Hosting is paused for this account">This account is suspended. Contact ParkFee support to appeal.<ButtonLink href="/help" variant="secondary">Get help</ButtonLink></EmptyState></div>;
  } else if (!data) {
    content = <StartHosting started={async () => { await refresh(); toast.success("You're a host now. Add your first space."); }} />;
  } else {
    const listing = data.listings.find(item => item.id === id && item.ownerId === data.owner.id);
    const booking = data.bookings.find(item => item.id === id && data.listings.some(space => space.id === item.listingId && space.ownerId === data.owner.id));
    const bookingMissing = <div className="card"><EmptyState title="Booking not found"><ButtonLink href="/host/schedule" variant="secondary">Back to schedule</ButtonLink></EmptyState></div>;
    const listingMissing = <div className="card"><EmptyState title="Parking space not found"><ButtonLink href="/host/parking" variant="secondary">Back to my parking</ButtonLink></EmptyState></div>;
    switch (section) {
      case "dashboard": content = <Dashboard data={data} run={run} busy={busy} />; break;
      case "schedule": content = <Schedule data={data} />; break;
      case "parking":
        content = id === "new" ? <ListingWizard data={data} run={run} busy={busy} />
          : !id ? <ParkingIndex data={data} />
          : !listing ? listingMissing
          : action === "edit" && listing.status !== "archived" ? <ListingWizard data={data} listing={listing} run={run} busy={busy} />
          : action === "availability" ? <ListingAvailability data={data} listing={listing} run={run} busy={busy} />
          : <ListingDetails data={data} listing={listing} run={run} busy={busy} />;
        break;
      case "bookings":
        content = !booking ? bookingMissing : action === "check-in" ? <CheckIn booking={booking} run={run} busy={busy} />
          : action === "cancel" ? <CancelBooking booking={booking} run={run} busy={busy} /> : <BookingDetails booking={booking} data={data} run={run} busy={busy} />;
        break;
      case "revenue": content = <Revenue data={data} />; break;
      case "transactions": content = <Transactions data={data} />; break;
      case "payouts": content = <Payouts data={data} run={run} busy={busy} />; break;
      case "notifications": content = <Notifications data={data} run={run} busy={busy} />; break;
      case "profile": content = <OwnerProfile owner={data.owner} run={run} busy={busy} />; break;
      case "onboarding": content = <OwnerProfile owner={data.owner} onboarding run={run} busy={busy} />; break;
      case "settings": content = <Settings owner={data.owner} run={run} busy={busy} logout={() => void signOut()} />; break;
    }
  }
  const hosting = Boolean(data);

  return (
    <div className="pf-app min-h-dvh lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      {/* Sidebar (desktop) */}
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-border px-3 py-5 lg:flex">
        <div className="flex items-center gap-2 px-2">
          <AppLogo href="/host" />
          <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-accent-foreground">Host</span>
        </div>
        <ModeSwitch mode="host" className="mx-2 mt-6 self-start" />
        {hosting && (
          <nav aria-label="Hosting" className="mt-6">
            <ul className="space-y-0.5">
              {[...PRIMARY, ...SECONDARY].map(({ href, label, Icon }, index) => {
                const on = navActive(href, pathname);
                return (
                  <li key={href} className={cn(index === PRIMARY.length && "mt-4 border-t border-border pt-4")}>
                    <Link href={href} aria-current={on ? "page" : undefined}
                      className={cn("relative flex h-10 items-center gap-3 rounded-[10px] px-3 text-[15px] font-medium transition-colors", on ? "text-foreground" : "text-muted-foreground hover:text-foreground")}>
                      {on && <motion.span layoutId="pf-host-nav" className="absolute inset-0 rounded-[10px] bg-field" transition={{ type: "spring", damping: 34, stiffness: 420 }} />}
                      <Icon className="relative size-[18px]" strokeWidth={on ? 2.2 : 1.8} />
                      <span className="relative flex-1">{label}</span>
                      {href === "/host/notifications" && unread > 0 && <span className="relative rounded-full bg-foreground px-1.5 text-xs font-semibold tabular-nums text-background" aria-label={`${unread} unread`}>{unread}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        )}
        <div className="mt-auto space-y-3 px-2">
          {isMock && <MockBadge>Demo workspace</MockBadge>}
          <div className="flex items-center gap-2 border-t border-border pt-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-foreground text-xs font-semibold text-background">{initials(name)}</span>
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{name}</span>
            <button type="button" onClick={() => void signOut()} className="grid size-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-field hover:text-foreground" aria-label="Sign out"><LogOut className="size-4" /></button>
          </div>
        </div>
      </aside>

      <div className="min-w-0">
        {/* Top bar (tablet and phone) */}
        <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur-xl backdrop-saturate-150 lg:hidden">
          <div className="flex h-14 items-center gap-2 px-4">
            <AppLogo href="/host" className="[&>span]:hidden sm:[&>span]:inline" />
            <ModeSwitch mode="host" className="ml-1" />
            <div className="ml-auto flex items-center gap-1">
              {isMock && <MockBadge className="hidden sm:inline-flex">Demo</MockBadge>}
              {hosting && (
                <Link href="/host/notifications" className="relative grid size-10 place-items-center rounded-full transition-colors hover:bg-field" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
                  <Bell className="size-5" strokeWidth={1.8} />
                  {unread > 0 && <span className="absolute right-2 top-2 size-2 rounded-full bg-destructive ring-2 ring-background" />}
                </Link>
              )}
              <Link href="/host/settings" className="grid size-10 place-items-center rounded-full transition-colors hover:bg-field" aria-label="Host settings"><Settings2 className="size-5" strokeWidth={1.8} /></Link>
            </div>
          </div>
        </header>

        <main id="main" className="host-app mx-auto w-full max-w-6xl px-4 pb-28 pt-6 md:px-8 lg:pb-16 lg:pt-10">
          <motion.div key={pathname} initial={reducedMotion ? false : { opacity: 0, y: 3 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reducedMotion ? 0 : 0.16 }}>
            {content}
          </motion.div>
        </main>
      </div>

      {/* Phone and tablet tab bar */}
      {hosting && (
        <nav aria-label="Hosting" className="fixed inset-x-0 bottom-0 z-50 border-t border-border bg-background/85 pb-safe backdrop-blur-xl backdrop-saturate-150 lg:hidden">
          <ul className="mx-auto grid max-w-lg grid-cols-5">
            {PHONE.map(({ href, short, Icon }) => {
              const on = navActive(href, pathname);
              return (
                <li key={href}>
                  <Link href={href} aria-current={on ? "page" : undefined} className={cn("flex h-[52px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors", on ? "text-foreground" : "text-muted-foreground")}>
                    <Icon className="size-6" strokeWidth={on ? 2.2 : 1.7} />
                    {short}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
    </div>
  );
}
