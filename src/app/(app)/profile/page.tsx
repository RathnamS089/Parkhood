import type { Metadata } from "next";
import Link from "next/link";
import { Car, ChevronRight, HelpCircle, Home, LogOut, Settings, Shield } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/misc";
import { requireOnboarded } from "@/lib/auth";
import { formatIST } from "@/lib/utils";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const s = await requireOnboarded();
  const isHost = s.roles.includes("host");
  const links = [
    { href: "/vehicles", label: "My vehicles", Icon: Car },
    { href: isHost ? "/host" : "/host/start", label: isHost ? "Host dashboard" : "Become a host", Icon: Home },
    { href: "/settings", label: "Settings", Icon: Settings },
    { href: "/help", label: "Help and support", Icon: HelpCircle },
    ...(s.roles.includes("admin") ? [{ href: "/admin", label: "Admin dashboard", Icon: Shield }] : []),
  ];
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Profile" />
      <Card className="mb-6 flex items-center gap-4 p-5">
        <div className="grid size-14 place-items-center rounded-full bg-primary text-xl font-semibold text-primary-foreground" aria-hidden>
          {(s.profile.full_name ?? "?").slice(0, 1).toUpperCase()}
        </div>
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold">{s.profile.full_name}</p>
          <p className="truncate text-sm text-muted-foreground">{s.email ?? s.profile.phone}</p>
          <div className="mt-1 flex gap-1.5">
            <Badge>Driver</Badge>
            {isHost && <Badge tone="success">Host</Badge>}
            {s.roles.includes("admin") && <Badge tone="demo">Admin</Badge>}
          </div>
        </div>
      </Card>
      <Card>
        <ul className="divide-y">
          {links.map(({ href, label, Icon }) => (
            <li key={href}>
              <Link href={href} className="flex items-center gap-3 px-5 py-4 hover:bg-muted">
                <Icon className="size-5 text-muted-foreground" aria-hidden />
                <span className="flex-1">{label}</span>
                <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
          <li>
            <form action="/auth/signout" method="post">
              <button className="flex w-full items-center gap-3 px-5 py-4 text-left text-destructive hover:bg-muted cursor-pointer">
                <LogOut className="size-5" aria-hidden /> Sign out
              </button>
            </form>
          </li>
        </ul>
      </Card>
      <p className="mt-6 text-center text-xs text-muted-foreground">Member since {formatIST(s.profile.created_at, { dateStyle: "medium" })}</p>
    </div>
  );
}
