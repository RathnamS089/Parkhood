"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Bell, Bookmark, CalendarDays, Car, Compass, FlaskConical, Home, Timer, User } from "lucide-react";
import { toast } from "sonner";
import { APP_MODE, isMockMode } from "@/driver/config";
import { useSession } from "@/driver/hooks/session";
import { useCountdown } from "@/driver/hooks/use-countdown";
import { bookingService, notificationService } from "@/driver/services";
import type { Booking } from "@/driver/types";
import { cn } from "@/lib/utils";
import { GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupText } from "@/components/liquid-glass/glass-button-group";
import { GlassCard } from "@/components/liquid-glass/glass-card";
import { GlassTabs } from "@/components/liquid-glass/glass-tabs";
import { AppLogo } from "./brand";
import { useGlass } from "./glass";

export const DRIVER_TABS = [
  { href: "/", label: "Explore", Icon: Compass, match: (p: string) => p === "/" || p.startsWith("/explore") },
  { href: "/bookings", label: "Bookings", Icon: CalendarDays, match: (p: string) => p.startsWith("/bookings") },
  { href: "/saved", label: "Saved", Icon: Bookmark, match: (p: string) => p.startsWith("/saved") },
  { href: "/profile", label: "Profile", Icon: User, match: (p: string) => ["/profile", "/vehicles", "/settings", "/help", "/notifications"].some((x) => p.startsWith(x)) },
] as const;

/** Flow screens (details, booking, checkout, active parking) use a sticky action bar instead of the tab bar. */
export const isFlowRoute = (p: string) => /^\/(parking\/|checkout|bookings\/[^/]+)/.test(p);
/** Map-first screens fill the window under the top bar, with their own panel. */
export const isMapRoute = (p: string) => p === "/" || p.startsWith("/explore");

function useLiveCounts(pathname: string, signedIn: boolean) {
  const [unread, setUnread] = useState(0);
  const [current, setCurrent] = useState<Booking | null>(null);
  useEffect(() => {
    if (!signedIn) return;
    let alive = true;
    const run = () => {
      notificationService.unreadCount().then((n) => alive && setUnread(n)).catch(() => {});
      bookingService.active().then((b) => alive && setCurrent(b)).catch(() => {});
    };
    run();
    const t = setInterval(run, 30_000);
    return () => { alive = false; clearInterval(t); };
  }, [pathname, signedIn]);
  return { unread, current };
}

type AppMode = "driver" | "host";

/** Driver / Host as a glass segmented control: the lens slides to the mode you pick. */
function ModeSwitch() {
  const router = useRouter();
  const [mode, setMode] = useState<AppMode>("driver");
  async function pick(next: AppMode) {
    setMode(next);
    if (next === "driver") return;
    if (APP_MODE !== "shared") {
      toast.info("Hosting runs on the shared backend", { description: "In mock mode the owner side isn't connected. Set NEXT_PUBLIC_APP_MODE=shared with Supabase to use it." });
      window.setTimeout(() => setMode("driver"), 650);
      return;
    }
    const res = await fetch("/api/me/mode", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode: "host" }) });
    router.push(res.ok ? "/host" : "/host/start");
  }
  return (
    <GlassTabs<AppMode> aria-label="App mode" size="md" value={mode} onValueChange={pick} className="bg-foreground/[0.05] dark:bg-white/10"
      highlightClassName="bg-white shadow-[0_1px_3px_rgb(0_0_0/0.12)] dark:bg-white/20"
      options={[{ value: "driver", label: "Driver", icon: <Car /> }, { value: "host", label: "Host", icon: <Home /> }]} />
  );
}

export function DriverShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { session } = useSession();
  const { unread, current } = useLiveCounts(pathname, Boolean(session));
  const flow = isFlowRoute(pathname);
  const mapRoute = isMapRoute(pathname);
  const initial = session?.user.full_name?.[0]?.toUpperCase() ?? "?";
  const glass = useGlass();

  return (
    <div className="pf-app isolate flex min-h-dvh flex-col">
      {!mapRoute && <div aria-hidden className="pf-ambient" />}
      {/* Desktop / tablet top bar: Liquid Glass islands. On map screens (from 1024px) it floats over the map. */}
      <header className={cn("top-0 z-50 hidden md:block", mapRoute ? "sticky lg:pointer-events-none lg:fixed lg:inset-x-0" : "sticky")}>
        <div aria-hidden className={cn("pointer-events-none absolute inset-0", mapRoute ? "border-b border-border bg-background/90 backdrop-blur lg:hidden" : "-bottom-5 bg-gradient-to-b from-background/90 from-50% to-transparent")} />
        <div className={cn("relative mx-auto flex h-16 items-center gap-3 px-4 lg:h-[4.5rem]", mapRoute ? "max-w-none" : "max-w-6xl md:px-6")}>
          <GlassCard material={glass.material} className={cn("pointer-events-auto flex h-12 items-center rounded-full pl-2 pr-4", glass.tint)}>
            <AppLogo />
          </GlassCard>
          <nav aria-label="Main" className="pointer-events-auto">
            <GlassButtonGroup size="lg" material={glass.material} className={glass.tint}>
              {DRIVER_TABS.map(({ href, label, Icon, match }) => {
                const on = match(pathname);
                return (
                  <GlassButtonGroupItem key={href} asChild>
                    <Link href={href} aria-current={on ? "page" : undefined} className={cn("relative gap-2 text-sm", on ? "text-foreground" : "text-foreground/60 hover:text-foreground")}>
                      {on && <motion.span layoutId="pf-desk-nav" className="absolute inset-1 rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.12)] dark:bg-white/15 dark:shadow-none" transition={{ type: "spring", damping: 30, stiffness: 400 }} />}
                      <Icon className="relative size-4" /><span className="relative">{label}</span>
                    </Link>
                  </GlassButtonGroupItem>
                );
              })}
            </GlassButtonGroup>
          </nav>
          <div className="pointer-events-auto ml-auto">
            <GlassButtonGroup size="lg" material={glass.material} className={cn("gap-1", glass.tint)}>
              {/* Inside glass, the label paints no chip of its own: colour and an icon carry it. */}
              {isMockMode && <GlassButtonGroupText className="!opacity-100 gap-1.5 px-2 text-xs font-semibold text-amber-700 dark:text-amber-300"><FlaskConical className="size-3.5" aria-hidden />Mock mode</GlassButtonGroupText>}
              {session && <ModeSwitch />}
              {session ? (
                <>
                  <GlassButtonGroupItem asChild>
                    <Link href="/notifications" className="relative" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
                      <Bell className="size-5" />
                      {unread > 0 && <span className="absolute right-2 top-2 size-2.5 rounded-full bg-destructive ring-2 ring-white dark:ring-[#22262b]" />}
                    </Link>
                  </GlassButtonGroupItem>
                  <GlassButtonGroupItem asChild>
                    <Link href="/profile" aria-label="Profile" className="!px-1">
                      <span className="flex size-9 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">{initial}</span>
                    </Link>
                  </GlassButtonGroupItem>
                </>
              ) : (
                <GlassButtonGroupItem asChild>
                  <Link href={`/login?next=${encodeURIComponent(pathname)}`} className="text-sm font-semibold text-accent-text">Sign in</Link>
                </GlassButtonGroupItem>
              )}
            </GlassButtonGroup>
          </div>
        </div>
      </header>

      <main id="main" className={cn("flex-1", mapRoute ? "" : flow ? "pb-28" : "pb-28 md:pb-10")}>{children}</main>

      {/* Active parking shortcut (map screens show it in their panel) */}
      {current && !mapRoute && !pathname.startsWith(`/bookings/${current.id}`) && <ActivePill booking={current} raised={!flow} />}

      {/* Mobile bottom navigation */}
      {!flow && (
        <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-50 border-t border-border bg-card/95 pb-safe backdrop-blur md:hidden">
          <ul className="mx-auto grid max-w-md grid-cols-4">
            {DRIVER_TABS.map(({ href, label, Icon, match }) => {
              const on = match(pathname);
              return (
                <li key={href}>
                  <Link href={href} aria-current={on ? "page" : undefined} className={cn("relative flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium", on ? "text-accent-text" : "text-muted-foreground")}>
                    {on && <motion.span layoutId="pf-tab-dot" className="absolute top-1.5 h-1 w-6 rounded-full bg-primary" transition={{ type: "spring", damping: 30, stiffness: 400 }} />}
                    <Icon className="size-[22px]" strokeWidth={on ? 2.3 : 1.8} />
                    {label}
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

function ActivePill({ booking, raised }: { booking: Booking; raised: boolean }) {
  const active = booking.status === "active";
  const cd = useCountdown(active ? booking.ends_at : booking.starts_at);
  const href = active ? `/bookings/${booking.id}/active` : `/bookings/${booking.id}`;
  if (!cd) return null;
  if (!active && cd.ms > 6 * 3_600_000) return null; // only upcoming within 6 h
  return (
    <motion.div initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className={cn("fixed inset-x-0 z-40 flex justify-center px-4", raised ? "bottom-[calc(76px+env(safe-area-inset-bottom))] md:bottom-6" : "bottom-24")}>
      <Link href={href} className="flex max-w-md flex-1 items-center gap-3 rounded-2xl bg-foreground px-4 py-3 text-background shadow-lg">
        <span className="flex size-9 items-center justify-center rounded-full bg-primary text-primary-foreground"><Timer className="size-5" /></span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{active ? "Parked now" : "Upcoming parking"} · {booking.parking.title}</span>
          <span className="block text-xs opacity-75">{active ? (cd.overdue ? `Overdue by ${cd.label.slice(1)}` : `${cd.label} left`) : `Starts in ${cd.label}`}</span>
        </span>
      </Link>
    </motion.div>
  );
}

/** Page header with optional back button, used on mobile and desktop. */
export function AppHeader({ title, back, actions, subtitle, wide }: { title: string; back?: string | true; actions?: React.ReactNode; subtitle?: React.ReactNode; wide?: boolean }) {
  const router = useRouter();
  return (
    <div className="sticky top-0 z-30 border-b border-border/60 bg-background/90 backdrop-blur md:static md:border-0 md:bg-transparent">
      <div className={cn("mx-auto flex h-14 items-center gap-2 px-4 md:h-auto md:px-6 md:pt-8 md:pb-2", wide ? "max-w-6xl" : "max-w-3xl")}>
        {back && (
          <button type="button" onClick={() => (back === true ? router.back() : router.push(back))} className="-ml-2 rounded-full p-2 hover:bg-muted" aria-label="Back">
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m15 18-6-6 6-6" /></svg>
          </button>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-semibold tracking-[-0.02em] md:text-[28px] md:leading-tight md:tracking-[-0.025em]">{title}</h1>
          {subtitle && <p className="truncate text-xs text-muted-foreground md:mt-0.5 md:text-[15px]">{subtitle}</p>}
        </div>
        {actions}
      </div>
    </div>
  );
}

export function Page({ children, className, wide }: { children: React.ReactNode; className?: string; wide?: boolean }) {
  return <div className={cn("mx-auto w-full px-4 md:px-6", wide ? "max-w-6xl" : "max-w-3xl", className)}>{children}</div>;
}
