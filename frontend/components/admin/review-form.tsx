"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

const QUICK = [
  "Photos don't clearly show the space and entrance.",
  "Address and map pin don't match.",
  "Looks like a public road or common area.",
  "Sizes look wrong for the vehicles ticked.",
];

export function ReviewForm({ id }: { id: string }) {
  const router = useRouter();
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);

  async function review(approve: boolean) {
    if (!approve && notes.trim().length < 5) return toast.error("Write the host a reason so they can fix it");
    setBusy(approve ? "approve" : "reject");
    const res = await fetch(`/api/admin/listings/${id}/review`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ approve, notes: notes.trim() || null }),
    });
    const body = await res.json().catch(() => null);
    setBusy(null);
    if (!res.ok) return toast.error(body?.error?.message ?? "Could not save the review");
    toast.success(approve ? "Approved and published" : "Sent back to the host");
    router.push("/admin/listings");
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <label htmlFor="notes" className="text-sm font-semibold">Note to the host</label>
      <textarea id="notes" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000}
        className="w-full rounded-md border-2 border-input bg-card px-4 py-3 text-sm focus:border-foreground" placeholder="Required when asking for changes. The host sees this." />
      <div className="flex flex-wrap gap-1.5">
        {QUICK.map((q) => (
          <button key={q} type="button" onClick={() => setNotes((n) => (n ? `${n} ${q}` : q))} className="rounded-full bg-muted px-2.5 py-1 text-xs hover:bg-foreground hover:text-background">{q}</button>
        ))}
      </div>
      <div className="flex gap-2">
        <Button variant="accent" onClick={() => review(true)} loading={busy === "approve"} disabled={busy !== null}><Check /> Approve and publish</Button>
        <Button variant="outline" onClick={() => review(false)} loading={busy === "reject"} disabled={busy !== null}><X /> Ask for changes</Button>
      </div>
    </div>
  );
}
