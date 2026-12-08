"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getBrowserClient } from "@/lib/supabase/client";
import { cn, formatIST } from "@/lib/utils";

type Item = { id: string; title: string; body: string; link: string | null; read_at: string | null; created_at: string };

export function NotificationList({ items }: { items: Item[] }) {
  const router = useRouter();
  const [list, setList] = useState(items);
  const unread = list.filter((n) => !n.read_at).length;

  async function markAll() {
    const now = new Date().toISOString();
    setList((l) => l.map((n) => ({ ...n, read_at: n.read_at ?? now })));
    await getBrowserClient().from("notifications").update({ read_at: now }).is("read_at", null);
    router.refresh();
  }

  return (
    <div className="space-y-3">
      {unread > 0 && <Button variant="outline" size="sm" onClick={markAll}>Mark all as read</Button>}
      <ul className="space-y-2">
        {list.map((n) => (
          <li key={n.id}>
            <Card className={cn("p-4", !n.read_at && "border-accent/40 bg-accent-soft/40")}>
              <div className="flex justify-between gap-3">
                <p className="font-medium">{n.title}</p>
                <time className="shrink-0 text-xs text-muted-foreground">{formatIST(n.created_at)}</time>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{n.body}</p>
              {n.link && <Link href={n.link} className="mt-2 inline-block text-sm font-medium text-accent">View</Link>}
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}
