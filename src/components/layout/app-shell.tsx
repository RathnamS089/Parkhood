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
      <header className="sticky top-0 z-30 border-b bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4">
          <Logo href={mode === "host" ? "/host" : "/explore"} />
          <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
            {nav.map(({ href, label }) => (
              <Link key={href} href={href} aria-current={isActive(href) ? "page" : undefined}
                className={cn("rounded-md px-3 py-2 text-sm", isActive(href) ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground")}>
                {label}
                {href === "/notifications" && unread > 0 && <span className="ml-1 rounded-full bg-accent px-1.5 text-xs text-accent-foreground">{unread}</span>}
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

      <nav aria-label="Primary" className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 backdrop-blur md:hidden">
        <ul className="mx-auto grid max-w-md grid-cols-5">
          {nav.map(({ href, label, Icon }) => {
            const active = isActive(href);
            return (
              <li key={href}>
                <Link href={href} aria-current={active ? "page" : undefined}
                  className={cn("relative flex flex-col items-center gap-0.5 py-2 text-[11px]", active ? "text-accent font-medium" : "text-muted-foreground")}>
                  <Icon className="size-5" aria-hidden />
                  {label}
                  {href === "/notifications" && unread > 0 && (
                    <span className="absolute right-[28%] top-1 size-2 rounded-full bg-accent" aria-label={`${unread} unread`} />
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
