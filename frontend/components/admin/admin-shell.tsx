"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Activity, Gauge, IndianRupee, LifeBuoy, LogOut, ShieldCheck, Users } from "lucide-react";
import { isMockMode } from "@shared/driver/config";
import { SessionProvider, useSession } from "@/driver/hooks/session";
import { authService } from "@/driver/services";
import { adminService } from "@/admin/service";
import { cn } from "@/lib/utils";
import { AppLogo } from "@/components/driver/brand";
import { EmptyState, MockBadge, Skeleton, buttonVariants } from "@/components/driver/ui";

const NAV = [
  { href: "/admin", label: "Overview", Icon: Gauge, match: (p: string) => p === "/admin" },
  { href: "/admin/listings", label: "Listings", Icon: ShieldCheck, match: (p: string) => p.startsWith("/admin/listings"), count: "listings" as const },
  { href: "/admin/disputes", label: "Disputes", Icon: LifeBuoy, match: (p: string) => p.startsWith("/admin/disputes"), count: "disputes" as const },
  { href: "/admin/money", label: "Money", Icon: IndianRupee, match: (p: string) => p.startsWith("/admin/money") },
  { href: "/admin/users", label: "Users", Icon: Users, match: (p: string) => p.startsWith("/admin/users") },
  { href: "/admin/live", label: "Live", Icon: Activity, match: (p: string) => p.startsWith("/admin/live") },
];

/** Waiting listings and open disputes, for the nav. Refreshed on every page change. */
function useCounts(pathname: string, enabled: boolean) {
  const [counts, setCounts] = useState<{ listings: number; disputes: number }>({ listings: 0, disputes: 0 });
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    adminService.overview().then((o) => alive && setCounts({ listings: o.pending_listings, disputes: o.open_disputes })).catch(() => {});
    return () => { alive = false; };
  }, [pathname, enabled]);
  return counts;
}

export function AdminRoot({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <AdminShell>{children}</AdminShell>
    </SessionProvider>
  );
}

function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { session, loading } = useSession();
  const isAdmin = Boolean(session?.user.roles?.includes("admin"));
  const counts = useCounts(pathname, isAdmin);

  useEffect(() => {
    if (!loading && !session) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [loading, session, pathname, router]);

  async function signOut() {
    await authService.signOut();
    router.replace("/login?next=/admin");
  }

  if (loading || !session) {
    return (
      <div className="pf-app mx-auto max-w-5xl space-y-4 px-6 pt-16" aria-busy="true" aria-label="Loading">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (!isAdmin) {
    return (
      <main id="main" className="pf-app flex min-h-dvh items-center justify-center px-6">
        <EmptyState icon={<ShieldCheck />} title="Admins only" description="This part of ParkFee is for the operations team. Your account doesn't have the admin role."
          action={<Link href="/" className={buttonVariants({ variant: "outline" })}>Back to ParkFee</Link>} />
      </main>
    );
  }

  const name = session.user.full_name ?? session.user.email;
  return (
    <div className="pf-app min-h-dvh lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      {/* Sidebar (desktop) */}
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-border px-3 py-5 lg:flex">
        <div className="flex items-center gap-2 px-2">
          <AppLogo href="/admin" />
          <span className="rounded-full bg-foreground px-2 py-0.5 text-[11px] font-semibold text-background">Admin</span>
        </div>
        <nav aria-label="Admin" className="mt-8">
          <ul className="space-y-0.5">
            {NAV.map(({ href, label, Icon, match, count }) => {
              const on = match(pathname);
              const n = count ? counts[count] : 0;
              return (
                <li key={href}>
                  <Link href={href} aria-current={on ? "page" : undefined}
                    className={cn("relative flex h-10 items-center gap-3 rounded-[10px] px-3 text-[15px] font-medium transition-colors", on ? "text-foreground" : "text-muted-foreground hover:text-foreground")}>
                    {on && <motion.span layoutId="pf-admin-nav" className="absolute inset-0 rounded-[10px] bg-field" transition={{ type: "spring", damping: 34, stiffness: 420 }} />}
                    <Icon className="relative size-[18px]" strokeWidth={on ? 2.2 : 1.8} />
                    <span className="relative flex-1">{label}</span>
                    {n > 0 && <span className="relative rounded-full bg-foreground px-1.5 text-xs font-semibold tabular-nums text-background" aria-label={`${n} waiting`}>{n}</span>}
                    {href === "/admin/live" && <span aria-hidden className="pf-live-dot relative size-2 rounded-full bg-[var(--slot-selected)] text-[var(--slot-selected)]" />}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="mt-auto space-y-3 px-2">
          {isMockMode && <MockBadge>Demo data</MockBadge>}
          <Link href="/" className="block text-sm text-muted-foreground transition-colors hover:text-foreground">Back to ParkFee</Link>
          <div className="flex items-center gap-2 border-t border-border pt-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-foreground text-sm font-semibold text-background">{name[0]?.toUpperCase()}</span>
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{name}</span>
            <button type="button" onClick={() => void signOut()} className="grid size-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-field hover:text-foreground" aria-label="Sign out"><LogOut className="size-4" /></button>
          </div>
        </div>
      </aside>

      <div className="min-w-0">
        {/* Top bar (tablet and phone) */}
        <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur-xl lg:hidden">
          <div className="flex h-14 items-center gap-2 px-4">
            <AppLogo href="/admin" />
            <span className="rounded-full bg-foreground px-2 py-0.5 text-[11px] font-semibold text-background">Admin</span>
            <div className="ml-auto flex items-center gap-2">
              {isMockMode && <MockBadge>Demo data</MockBadge>}
              <button type="button" onClick={() => void signOut()} className="grid size-9 place-items-center rounded-full text-muted-foreground hover:bg-field" aria-label="Sign out"><LogOut className="size-4" /></button>
            </div>
          </div>
          <nav aria-label="Admin" className="no-scrollbar overflow-x-auto px-3 pb-2">
            <ul className="flex gap-1">
              {NAV.map(({ href, label, match, count }) => {
                const on = match(pathname);
                const n = count ? counts[count] : 0;
                return (
                  <li key={href}>
                    <Link href={href} aria-current={on ? "page" : undefined} className={cn("flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-sm font-medium", on ? "bg-foreground text-background" : "text-muted-foreground")}>
                      {label}{n > 0 && <span className="tabular-nums opacity-80">{n}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </header>
        <main id="main" className="mx-auto w-full max-w-6xl px-4 pb-16 pt-6 md:px-8 lg:pt-10">{children}</main>
      </div>
    </div>
  );
}
