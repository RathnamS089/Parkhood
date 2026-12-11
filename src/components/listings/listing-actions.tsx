"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontal, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/** `query` (from prefillQuery) opens the new draft with a real lot already pinned. */
export function NewListingButton({ label = "Add a parking space", variant = "accent" as const, query = "" }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function create() {
    setBusy(true);
    const res = await fetch("/api/host/listings", { method: "POST" });
    const body = await res.json().catch(() => null);
    if (!res.ok) { setBusy(false); return toast.error(body?.error?.message ?? "Could not start a listing"); }
    router.push(`/host/listings/${body.id}?step=1${query}`);
  }
  return <Button variant={variant} onClick={create} loading={busy}><Plus /> {label}</Button>;
}

const ACTIONS: Record<string, { status: "paused" | "published" | "archived" | "draft" | "delete"; label: string; confirm?: string }[]> = {
  draft: [{ status: "delete", label: "Delete draft", confirm: "Delete this draft and its photos?" }],
  rejected: [{ status: "delete", label: "Delete", confirm: "Delete this listing and its photos?" }],
  pending_verification: [{ status: "draft", label: "Withdraw to draft" }],
  published: [{ status: "paused", label: "Pause" }, { status: "archived", label: "Archive", confirm: "Archive this listing? Drivers won't be able to find it." }],
  paused: [{ status: "published", label: "Resume" }, { status: "archived", label: "Archive", confirm: "Archive this listing?" }],
  archived: [],
};

export function ListingActions({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const actions = ACTIONS[status] ?? [];
  if (!actions.length) return null;

  async function run(a: (typeof actions)[number]) {
    if (a.confirm && !window.confirm(a.confirm)) return;
    setBusy(a.status);
    const res = a.status === "delete"
      ? await fetch(`/api/host/listings/${id}`, { method: "DELETE" })
      : await fetch(`/api/host/listings/${id}/status`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: a.status }) });
    const body = await res.json().catch(() => null);
    setBusy(null);
    setOpen(false);
    if (!res.ok) return toast.error(body?.error?.message ?? "Could not update the listing");
    toast.success(a.status === "delete" ? "Deleted" : "Updated");
    router.refresh();
  }

  return (
    <div className="relative">
      <Button variant="ghost" size="icon" aria-label="More actions" aria-expanded={open} onClick={() => setOpen((o) => !o)}><MoreHorizontal /></Button>
      {open && (
        <div role="menu" className="absolute right-0 z-20 mt-1 w-48 overflow-hidden rounded-2xl border-2 border-foreground bg-card p-1 shadow-[4px_4px_0_var(--deep)]">
          {actions.map((a) => (
            <button key={a.status} role="menuitem" disabled={busy !== null} onClick={() => run(a)}
              className="block w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-muted disabled:opacity-50">
              {busy === a.status ? "Working…" : a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
