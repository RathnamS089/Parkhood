import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card } from "@/components/ui/card";
import { Badge, EmptyState } from "@/components/ui/misc";
import { requireAdmin } from "@/lib/auth";
import { STATUS_LABEL } from "@/lib/listing";
import { createClient } from "@/lib/supabase/server";
import { cn, formatIST } from "@/lib/utils";

export const metadata: Metadata = { title: "Verification queue" };

const TABS = { pending: ["pending_verification"], reviewed: ["published", "rejected", "paused"] } as const;

export default async function AdminListingsPage({ searchParams }: PageProps<"/admin/listings">) {
  await requireAdmin();
  const tab = (await searchParams).tab === "reviewed" ? "reviewed" : "pending";
  const supabase = await createClient();
  const { data } = await supabase
    .from("properties")
    .select("id, title, locality, status, is_demo, updated_at, verified_at, verification_requests(created_at, status, document_paths)")
    .in("status", [...TABS[tab]])
    .order("updated_at", { ascending: tab === "pending" })
    .limit(100);
  const rows = data ?? [];
  return (
    <>
      <PageHeader title="Verification queue" description="Oldest first. Check photos, pin and documents before a listing goes live." />
      <nav className="mb-4 flex gap-2">
        {(["pending", "reviewed"] as const).map((t) => (
          <Link key={t} href={`?tab=${t}`} aria-current={t === tab ? "page" : undefined}
            className={cn("rounded-full border-2 px-4 py-1.5 text-sm font-semibold", t === tab ? "border-foreground bg-primary text-primary-foreground" : "border-foreground/20")}>
            {t === "pending" ? "Waiting" : "Reviewed"}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <EmptyState icon={<ShieldCheck />} title={tab === "pending" ? "Queue is clear" : "Nothing reviewed yet"} />
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => {
            const reqs = (r.verification_requests ?? []) as { created_at: string; status: string; document_paths: string[] }[];
            const latest = reqs.sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
            const st = STATUS_LABEL[r.status];
            return (
              <li key={r.id}>
                <Link href={`/admin/listings/${r.id}`}>
                  <Card className="pf-lift flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{r.title}</p>
                      <p className="text-sm text-muted-foreground">{r.locality ?? "No locality"} · submitted {latest ? formatIST(latest.created_at) : "–"}</p>
                    </div>
                    <div className="flex gap-1">
                      {r.is_demo && <Badge tone="demo">Demo</Badge>}
                      {latest?.document_paths?.length ? <Badge>{latest.document_paths.length} doc{latest.document_paths.length > 1 ? "s" : ""}</Badge> : null}
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </div>
                  </Card>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
