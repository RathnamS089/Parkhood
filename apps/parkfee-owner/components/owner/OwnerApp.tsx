"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { Bell, CalendarDays, Check, ChevronDown, ChevronRight, CircleParking, FlaskConical, LayoutGrid, LogOut, Moon, Settings2, Sun, UserRound, Wallet, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, Suspense, type ReactNode } from "react";
import { initials, type Theme, type Workspace } from "../../lib/owner/domain";
import { authService, isMock, notificationService, ownerService } from "../../lib/owner/services";
import { AuthScreen, Notifications, OwnerProfile, Settings } from "./Account";
import { Dashboard, type Run } from "./Dashboard";
import { Payouts, Revenue, Transactions } from "./Earnings";
import { ListingAvailability, ListingDetails, ListingWizard, ParkingIndex } from "./Parking";
import { BookingDetails, CancelBooking, CheckIn, Schedule } from "./Schedule";
import { Avatar, Brand, Button, ButtonLink, EmptyState, IconButton, InlineMessage, Skeleton } from "./ui";

const primary = [
  { href: "/dashboard", label: "Dashboard", mobile: "Dashboard", icon: LayoutGrid },
  { href: "/schedule", label: "Schedule", mobile: "Schedule", icon: CalendarDays },
  { href: "/parking", label: "My parking", mobile: "My Parking", icon: CircleParking },
  { href: "/revenue", label: "Earnings", mobile: "Earnings", icon: Wallet },
] as const;
const secondary = [
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/profile", label: "Profile", icon: UserRound },
  { href: "/settings", label: "Settings", icon: Settings2 },
] as const;
const authScreens = ["login", "register", "forgot-password", "reset-password"] as const;

function navActive(href: string, path: string) {
  if (path === href || path.startsWith(href + "/")) return true;
  return href === "/schedule" && path.startsWith("/bookings/") ||
    href === "/revenue" && ["/transactions", "/payouts"].includes(path);
}

const darkQuery = "(prefers-color-scheme: dark)";
function watchSystemTheme(onChange: () => void) {
  const media = window.matchMedia(darkQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}
function systemPrefersDark() {
  return window.matchMedia(darkQuery).matches;
}

const pageLabels: Record<string, string> = {
  dashboard: "Dashboard", schedule: "Schedule", bookings: "Bookings", parking: "My parking", revenue: "Earnings",
  payouts: "Payouts", transactions: "Transactions", notifications: "Notifications", profile: "Profile", settings: "Settings", onboarding: "Onboarding",
};

export function OwnerApp({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [section, id, action] = pathname.split("/").filter(Boolean);
  const authentication = authScreens.find(item => item === section);
  const [data, setData] = useState<Workspace | null>();
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const generation = useRef(0);
  const [preview, setPreview] = useState<Theme>();
  const [menu, setMenu] = useState(false);
  const [uiPath, setUiPath] = useState(pathname);
  if (uiPath !== pathname) {
    setUiPath(pathname);
    setPreview(undefined);
    setMenu(false);
  }
  const [toast, setToast] = useState<{ message: string; error: boolean; time: number }>();
  const ownerId = data?.owner.id;
  const theme = preview ?? data?.owner.preferences.theme ?? "system";
  const systemDark = useSyncExternalStore(watchSystemTheme, systemPrefersDark, () => false);
  const resolvedTheme = theme === "system" ? (systemDark ? "dark" : "light") : theme;
  const reducedMotion = useReducedMotion();

  const refresh = useCallback(async () => {
    const current = ++generation.current;
    try {
      const session = await authService.session();
      const workspace = session ? await ownerService.load() : null;
      if (workspace && workspace.owner.id !== session) throw new Error("The owner profile does not match this session.");
      if (current === generation.current) {
        setLoadError("");
        setData(workspace);
      }
    } catch (issue) {
      if (current === generation.current) { setLoadError((issue as Error).message); setData(null); }
      throw issue;
    }
  }, []);

  useEffect(() => { void refresh().catch(() => {}); }, [refresh]);
  useEffect(() => {
    if (!authentication && data === null && !loadError) router.replace("/login");
  }, [authentication, data, loadError, router]);
  useEffect(() => {
    if (ownerId) return notificationService.subscribe(ownerId, () => { void refresh().catch(() => {}); });
  }, [ownerId, refresh]);
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/owner-sw.js").catch(() => {});
    }
  }, []);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => { document.documentElement.dataset.theme = theme === "system" ? (media.matches ? "dark" : "light") : theme; };
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [theme]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(undefined), toast.error ? 6500 : 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const run: Run = async (operation, success) => {
    if (lock.current) return false;
    lock.current = true; setBusy(true);
    try {
      await operation();
      await refresh();
      setPreview(undefined);
      if (success) setToast({ message: success, error: false, time: Date.now() });
      return true;
    } catch (issue) {
      setToast({ message: (issue as Error).message || "Something went wrong. Try again.", error: true, time: Date.now() });
      return false;
    } finally { lock.current = false; setBusy(false); }
  };

  function logout() {
    if (busy) return;
    setMenu(false);
    void run(authService.logout).then(ok => { if (ok) router.replace("/login"); });
  }

  if (authentication) return <AuthScreen key={authentication} mode={authentication} refresh={refresh} />;
  const listing = data?.listings.find(item => item.id === id && item.ownerId === ownerId);
  const booking = data?.bookings.find(item => item.id === id && data.listings.some(space => space.id === item.listingId && space.ownerId === ownerId));
  const unread = data?.notifications.filter(item => !item.read).length ?? 0;
  const hasProfile = Boolean(data?.owner);
  const bookingMissing = <div className="card"><EmptyState title="Booking not found"><ButtonLink href="/schedule" variant="secondary">Back to schedule</ButtonLink></EmptyState></div>;
  const listingMissing = <div className="card"><EmptyState title="Parking space not found"><ButtonLink href="/parking" variant="secondary">Back to my parking</ButtonLink></EmptyState></div>;

  let content: ReactNode = children;
  if (data) {
    switch (section) {
      case "dashboard": content = <Dashboard data={data} run={run} busy={busy} />; break;
      case "schedule": content = <Schedule data={data} />; break;
      case "parking":
        content = id === "new" ? <ListingWizard data={data} run={run} busy={busy} />
          : !id ? <ParkingIndex data={data} />
          : !listing ? listingMissing
          : action === "edit" && listing.status !== "archived" ? <ListingWizard data={data} listing={listing} run={run} busy={busy} />
          : action === "availability" ? <ListingAvailability data={data} listing={listing} run={run} busy={busy} />
          : <ListingDetails listing={listing} run={run} busy={busy} />;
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
      case "settings": content = <Settings owner={data.owner} run={run} busy={busy} logout={logout} previewTheme={setPreview} />; break;
    }
  }
  const ownerName = data?.owner.name ?? "Owner";

  return <div className="owner-app">
    <a className="skip-link" href="#owner-main">Skip to content</a>
    <aside className="sidebar">
      <div className="sidebar-brand"><Brand /><span>Owner workspace</span></div>
      <nav className="main-nav" aria-label="Owner navigation">
        <span className="nav-caption">WORKSPACE</span>
        {primary.map(({ href, icon: Icon, label }) => <Link className={navActive(href, pathname) ? "current" : ""} aria-current={navActive(href, pathname) ? "page" : undefined} href={href} key={href}><Icon size={18} /> {label}</Link>)}
        <span className="nav-caption account-caption">ACCOUNT</span>
        {secondary.map(({ href, icon: Icon, label }) => <Link className={navActive(href, pathname) ? "current" : ""} aria-current={navActive(href, pathname) ? "page" : undefined} href={href} key={href}>
          <Icon size={18} /> {label}{href === "/notifications" && unread > 0 && <span className="nav-count">{unread}</span>}
        </Link>)}
      </nav>
      {hasProfile && <Link className="sidebar-account" href="/profile"><Avatar initials={initials(ownerName)} size={36} /><span><strong>{ownerName}</strong><small>Parking owner</small></span><ChevronRight size={15} /></Link>}
    </aside>
    <div className="workspace">
      <header className="topbar">
        <div className="breadcrumb"><span>Workspace</span><ChevronRight size={13} /><strong>{pageLabels[section] ?? "ParkFee"}</strong></div>
        <div className="mobile-brand"><Brand /></div>
        <div className="topbar-actions">
          {isMock && <span className="demo-indicator"><FlaskConical size={14} /><span>Demo workspace</span></span>}
          {hasProfile && <IconButton label={resolvedTheme === "dark" ? "Use light mode" : "Use dark mode"} disabled={busy} onClick={() => {
            if (data) void run(() => ownerService.settings({ ...data.owner.preferences, theme: resolvedTheme === "dark" ? "light" : "dark" }));
          }}>{resolvedTheme === "dark" ? <Sun size={18} /> : <Moon size={18} />}</IconButton>}
          <Link className="icon-button notification-button" href="/notifications" aria-label={unread ? "Notifications, " + unread + " unread" : "Notifications"}><Bell size={18} />{unread > 0 && <i />}</Link>
          {hasProfile && <div className="account-menu-wrap">
            <button type="button" className="account-menu-button" aria-label="Owner profile menu" aria-expanded={menu} onClick={() => setMenu(!menu)} onKeyDown={event => { if (event.key === "Escape") setMenu(false); }}>
              <Avatar initials={initials(ownerName)} size={34} /><ChevronDown size={14} />
            </button>
            {menu && <div className="account-menu"><strong>{ownerName}</strong><small>{data?.owner.email}</small>
              <Link href="/profile" onClick={() => setMenu(false)}><UserRound size={16} /> Profile</Link><Link href="/settings" onClick={() => setMenu(false)}><Settings2 size={16} /> Settings</Link>
              <button onClick={logout}><LogOut size={16} /> Log out</button></div>}
          </div>}
        </div>
      </header>
      <main id="owner-main" className="main-content">
        {loadError ? <div className="card detail-card"><InlineMessage type="error">{loadError}</InlineMessage><div className="button-row">
          <Button onClick={() => { void refresh().catch(() => {}); }}>Retry</Button><ButtonLink href="/login" variant="secondary">Go to sign in</ButtonLink></div></div>
          : !data ? <Skeleton />
          : <motion.div key={pathname} initial={reducedMotion ? false : { opacity: 0, y: 3 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reducedMotion ? 0 : 0.16 }}>
            <Suspense fallback={<Skeleton />}>{content}</Suspense>
          </motion.div>}
      </main>
    </div>
    <nav className="mobile-nav" aria-label="Mobile owner navigation">
      {[...primary, { href: "/profile", mobile: "Profile", icon: UserRound }].map(({ href, icon: Icon, mobile }) => {
        const active = navActive(href, pathname) || href === "/profile" && ["/settings", "/onboarding"].includes(pathname);
        return <Link className={active ? "current" : ""} aria-current={active ? "page" : undefined} href={href} key={href}><Icon size={20} /><span>{mobile}</span></Link>;
      })}
    </nav>
    {toast && <div className={"toast " + (toast.error ? "toast-error" : "")} role={toast.error ? "alert" : "status"} key={toast.time}>
      {toast.error ? <X size={19} /> : <Check size={19} />}<span>{toast.message}</span><IconButton label="Dismiss message" onClick={() => setToast(undefined)}><X size={15} /></IconButton></div>}
  </div>;
}
