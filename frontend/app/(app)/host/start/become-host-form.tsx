"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export function BecomeHostForm() {
  const router = useRouter();
  const [agree, setAgree] = useState(false);
  const [loading, setLoading] = useState(false);

  async function submit() {
    setLoading(true);
    const res = await fetch("/api/host/become", { method: "POST" });
    setLoading(false);
    if (!res.ok) return toast.error("Could not set up hosting. Please try again.");
    toast.success("You're a host now. Let's set up your first space.");
    router.replace("/host");
    router.refresh();
  }

  return (
    <div className="space-y-4">
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 size-4 accent-[var(--accent)]" />
        <span>
          I have read the <Link href="/legal/host-agreement" target="_blank" className="underline">Host Agreement</Link>. I will only list
          parking I own or have written permission to rent, never public roads, footpaths or shared common areas without approval.
        </span>
      </label>
      <Button variant="accent" size="lg" className="w-full sm:w-auto" disabled={!agree} loading={loading} onClick={submit}>
        Start hosting
      </Button>
    </div>
  );
}
