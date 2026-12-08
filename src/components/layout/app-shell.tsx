"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { Shield } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AppMode } from "@/types/db";
import { Logo } from "./logo";
import { ModeSwitch } from "./mode-switch";
import { DRIVER_NAV, HOST_NAV } from "./nav-config";

export function AppShell({
  mode,
  isHost,
  isAdmin,
  unread,
  children,
}: {
  mode: AppMode;
  isHost: boolean;
  isAdmin: boolean;
  unread: number;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const nav = mode === "host" ? HOST_NAV : DRIVER_NAV;
  const isActive = (href: string) => (href === "/host" ? pathname === "/host" : pathname === href || pathname.startsWith(`${href}/`));

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
          <Logo href={mode === "host" ? "/host" : "/explore"} />
          <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
            {nav.map(({ href, label }) => (
              <Link key={href} href={href} aria-current={isActive(href) ? "page" : undefined}
                className={cn("relative px-3 py-2 text-[15px] font-medium", isActive(href) ? "text-foreground" : "text-muted-foreground hover:text-foreground")}>
                <span className="relative z-10">{label}</span>
                {isActive(href) && <motion.span layoutId="desk-nav" aria-hidden className="absolute inset-x-2 bottom-1.5 h-[9px] rounded-[2px] bg-pop pf-multiply dark:mix-blend-normal dark:opacity-70" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
                {href === "/notifications" && unread > 0 && <span className="relative z-10 ml-1 rounded-full bg-pop px-1.5 font-mono text-[10px] text-ink">{unread}</span>}
              </Link>
            ))}
            {isAdmin && (
              <Link href="/admin" className="ml-2 inline-flex items-center gap-1 rounded-md px-3 py-2 text-sm text-muted-foreground hover:text-foreground">
                <Shield className="size-4" aria-hidden /> Admin
              </Link>
            )}
          </nav>
          <ModeSwitch mode={mode} isHost={isHost} />
        </div>
      </header>

      <motion.main
        id="main"
        key={pathname}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18 }}
        className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-6 md:pb-12"
      >
        {children}
      </motion.main>

      <nav aria-label="Primary" className="pb-safe fixed inset-x-0 bottom-0 z-30 bg-ink text-paper dark:bg-card md:hidden">
        <ul className="mx-auto grid max-w-md grid-cols-5">
          {nav.map(({ href, label, Icon }) => {
            const active = isActive(href);
            return (
              <li key={href}>
                <Link href={href} aria-current={active ? "page" : undefined}
                  className={cn("relative flex flex-col items-center gap-1 py-2.5 text-[11px]", active ? "font-semibold" : "opacity-65")}>
                  <span className={cn("relative grid h-7 w-12 place-items-center rounded-full transition-transform active:scale-90", active && "text-ink")}>
                    {active && <motion.span layoutId="tab-pill" className="absolute inset-0 rounded-full bg-pop" transition={{ type: "spring", stiffness: 500, damping: 35 }} />}
                    <Icon className="relative size-5" aria-hidden />
                  </span>
                  {label}
                  {href === "/notifications" && unread > 0 && (
                    <span className="absolute right-[26%] top-1.5 size-2.5 rounded-full bg-sun ring-2 ring-ink dark:ring-card" aria-label={`${unread} unread`} />
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
