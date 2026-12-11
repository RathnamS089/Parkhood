"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { ListingPatch } from "@shared/lib/listing";

export type FieldErrors = Record<string, string | undefined>;

/** PATCH one wizard step; on success move to `nextStep` (if given). */
export function useSaveStep(listingId: string, onMissing: (m: string[]) => void) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});

  async function save(patch: ListingPatch, nextStep?: number) {
    setSaving(true);
    setErrors({});
    const res = await fetch(`/api/host/listings/${listingId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    });
    const body = await res.json().catch(() => null);
    setSaving(false);
    if (!res.ok) {
      const details = body?.error?.details as Record<string, string[]> | undefined;
      if (details) {
        const flat: FieldErrors = {};
        for (const [k, v] of Object.entries(details)) flat[k] = v?.[0];
        setErrors(flat);
      }
      toast.error(body?.error?.message ?? "Could not save");
      return false;
    }
    onMissing(body.missing ?? []);
    toast.success("Saved");
    if (nextStep) router.push(`?step=${nextStep}`, { scroll: true });
    router.refresh();
    return true;
  }
  return { save, saving, errors, setErrors };
}

/** Zod issues -> { field: message } using the first path segment after `data`. */
export function zodErrors(issues: { path: PropertyKey[]; message: string }[]): FieldErrors {
  const out: FieldErrors = {};
  for (const i of issues) out[i.path.map(String).join(".")] ??= i.message;
  return out;
}
