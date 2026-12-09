"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { BookmarkX } from "lucide-react";
import { toast } from "sonner";

export function UnsaveButton({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function remove() {
    setBusy(true);
    const res = await fetch(`/api/saved/${id}`, { method: "DELETE" });
    setBusy(false);
    if (!res.ok) return toast.error("Couldn't remove it. Try again.");
    toast.success("Removed from saved");
    router.refresh();
  }
  return (
    <button type="button" onClick={remove} disabled={busy} aria-label={`Remove ${title} from saved`}
      className="relative z-10 -m-1 rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50">
      <BookmarkX className="size-5" />
    </button>
  );
}
