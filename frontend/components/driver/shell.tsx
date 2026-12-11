"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Bell, Bookmark, CalendarDays, Gift, Search, Timer, User } from "lucide-react";
import { toast } from "sonner";
import { APP_MODE, isMockMode } from "@shared/driver/config";
import { useSession } from "@/driver/hooks/session";
import { useCountdown } from "@/driver/hooks/use-countdown";
import { bookingService, notificationService, rewardsService } from "@/driver/services";
import type { Booking } from "@shared/driver/types";
import { cn } from "@/lib/utils";
import { AppLogo } from "./brand";
import { MockBadge, buttonVariants } from "./ui";

export const DRIVER_TABS = [
  { href: "/", label: "Find parking", short: "Explore", Icon: Search, match: (p: string) => p === "/" || ["/explore", "/parking", "/checkout"].some((x) => p.startsWith(x)) },
  { href: "/bookings", label: "Bookings", short: "Bookings", Icon: CalendarDays, match: (p: string) => p.startsWith("/bookings") },
  { href: "/saved", label: "Saved", short: "Saved", Icon: Bookmark, match: (p: string) => p.startsWith("/saved") },
  { href: "/rewards", label: "Rewards", short: "Rewards", Icon: Gift, match: (p: string) => p.startsWith("/rewards") },
  { href: "/profile", label: "Account", short: "Account", Icon: User, match: (p: string) => ["/profile", "/vehicles", "/settings", "/help", "/notifications"].some((x) => p.startsWith(x)) },
].filter((t) => t.href !== "/rewards" || rewardsService.enabled);

/** Flow screens (details, booking, checkout, active parking) use a sticky action bar instead of the tab bar. */
export const isFlowRoute = (p: string) => /^\/(parking\/|checkout|bookings\/[^/]+)/.test(p);
/** Map-first screens fill the window under the top bar. */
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

/** Switch to the host side. In mock mode the host side isn't connected, so it says so. */
function HostLink() {
  const router = useRouter();
  async function go() {
    if (APP_MODE !== "shared") {
      toast.info("Hosting isn't in this demo", { description: "The demo covers finding and booking parking. Listing a space opens on the live app." });
      return;
    }
    const res = await fetch("/api/me/mode", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode: "host" }) });
    router.push(res.ok ? "/host" : "/host/start");
  }
  return <button type="button" onClick={go} className="flex h-9 items-center rounded-full px-3.5 text-[15px] font-medium text-muted-foreground transition-colors hover:bg-field hover:text-foreground">Host</button>;
}

/** The top bar on tablets and desktops: logo, text navigation, account. */
function TopBar({ pathname, signedIn, unread, initial, wide, admin }: { pathname: string; signedIn: boolean; unread: number; initial: string; wide: boolean; admin: boolean }) {
  return (
    <header className="sticky top-0 z-50 hidden border-b border-border bg-background/85 backdrop-blur-xl backdrop-saturate-150 md:block">
      <div className={cn("mx-auto flex h-16 items-center gap-6 px-6", wide ? "max-w-none" : "max-w-6xl")}>
        <AppLogo />
        <nav aria-label="Main">
          <ul className="flex items-center gap-1">
            {DRIVER_TABS.filter((t) => t.href !== "/profile").map(({ href, label, match }) => {
              const on = match(pathname);
              return (
                <li key={href}>
                  <Link href={href} aria-current={on ? "page" : undefined} className={cn("relative flex h-9 items-center rounded-full px-3.5 text-[15px] font-medium transition-colors duration-200", on ? "text-foreground" : "text-muted-foreground hover:text-foreground")}>
                    {on && <motion.span layoutId="pf-nav" className="absolute inset-0 rounded-full bg-field" transition={{ type: "spring", damping: 34, stiffness: 420 }} />}
                    <span className="relative">{label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="ml-auto flex items-center gap-1.5">
          {isMockMode && <MockBadge className="mr-2" />}
          {signedIn ? (
            <>
              <HostLink />
              {admin && <Link href="/admin" className="flex h-9 items-center rounded-full px-3.5 text-[15px] font-medium text-muted-foreground transition-colors hover:bg-field hover:text-foreground">Admin</Link>}
              <Link href="/notifications" className="relative grid size-10 place-items-center rounded-full text-foreground transition-colors hover:bg-field" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
                <Bell className="size-5" strokeWidth={1.8} />
                {unread > 0 && <span className="absolute right-2 top-2 size-2 rounded-full bg-destructive ring-2 ring-background" />}
              </Link>
              <Link href="/profile" aria-label="Account" aria-current={DRIVER_TABS[3].match(pathname) ? "page" : undefined}
                className="ml-1 grid size-9 place-items-center rounded-full bg-foreground text-sm font-semibold text-background ring-offset-2 ring-offset-background transition-[opacity,box-shadow] hover:opacity-85 aria-[current=page]:ring-2 aria-[current=page]:ring-foreground/25">{initial}</Link>
            </>
          ) : (
            <>
              <Link href={`/login?next=${encodeURIComponent(pathname)}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>Sign in</Link>
              <Link href={`/register?next=${encodeURIComponent(pathname)}`} className={buttonVariants({ size: "sm" })}>Sign up</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

export function DriverShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { session } = useSession();
  const { unread, current } = useLiveCounts(pathname, Boolean(session));
  const flow = isFlowRoute(pathname);
  const mapRoute = isMapRoute(pathname);
  const initial = session?.user.full_name?.[0]?.toUpperCase() ?? "?";

  return (
    <div className="pf-app isolate flex min-h-dvh flex-col">
      <TopBar pathname={pathname} signedIn={Boolean(session)} unread={unread} initial={initial} wide={mapRoute} admin={Boolean(session?.user.roles?.includes("admin"))} />

      <main id="main" className={cn("flex-1", mapRoute ? "" : flow ? "pb-28" : "pb-28 md:pb-12")}>{children}</main>

      {/* Active parking shortcut (map screens show it in their panel) */}
      {current && !mapRoute && !pathname.startsWith(`/bookings/${current.id}`) && <ActivePill booking={current} raised={!flow} />}

      {/* Phone tab bar */}
      {!flow && (
        <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-50 border-t border-border bg-background/85 pb-safe backdrop-blur-xl backdrop-saturate-150 md:hidden">
          <ul className="mx-auto grid max-w-md" style={{ gridTemplateColumns: `repeat(${DRIVER_TABS.length}, minmax(0, 1fr))` }}>
            {DRIVER_TABS.map(({ href, short, Icon, match }) => {
              const on = match(pathname);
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

function ActivePill({ booking, raised }: { booking: Booking; raised: boolean }) {
  const active = booking.status === "active";
  const cd = useCountdown(active ? booking.ends_at : booking.starts_at);
  const href = active ? `/bookings/${booking.id}/active` : `/bookings/${booking.id}`;
  if (!cd) return null;
  if (!active && cd.ms > 6 * 3_600_000) return null; // only upcoming within 6 h
  return (
    <motion.div initial={{ y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: "spring", damping: 30, stiffness: 300 }} className={cn("fixed inset-x-0 z-40 flex justify-center px-4", raised ? "bottom-[calc(68px+env(safe-area-inset-bottom))] md:bottom-6" : "bottom-24")}>
      <Link href={href} className="flex max-w-md flex-1 items-center gap-3 rounded-full bg-foreground py-2 pl-2 pr-5 text-background shadow-[0_8px_30px_rgb(0_0_0/0.2)]">
        <span className="flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground"><Timer className="size-5" /></span>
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
    <div className="sticky top-0 z-30 border-b border-border bg-background/85 backdrop-blur-xl backdrop-saturate-150 md:static md:border-0 md:bg-transparent md:backdrop-blur-none">
      <div className={cn("mx-auto flex h-14 items-center gap-2 px-4 md:h-auto md:px-6 md:pb-4 md:pt-10", wide ? "max-w-6xl" : "max-w-3xl")}>
        {back && (
          <button type="button" onClick={() => (back === true ? router.back() : router.push(back))} className="-ml-2 grid size-10 shrink-0 place-items-center rounded-full transition-colors hover:bg-field" aria-label="Back">
            <svg viewBox="0 0 24 24" className="size-[22px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6" /></svg>
          </button>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[17px] font-semibold tracking-[-0.01em] md:text-[34px] md:font-bold md:leading-[1.15] md:tracking-[-0.02em]">{title}</h1>
          {subtitle && <p className="truncate text-[13px] text-muted-foreground md:mt-1 md:text-[17px]">{subtitle}</p>}
        </div>
        {actions}
      </div>
    </div>
  );
}

export function Page({ children, className, wide }: { children: React.ReactNode; className?: string; wide?: boolean }) {
  return <div className={cn("mx-auto w-full px-4 md:px-6", wide ? "max-w-6xl" : "max-w-3xl", className)}>{children}</div>;
}
