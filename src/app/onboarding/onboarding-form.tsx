"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { VehicleFields, readVehicle } from "@/components/vehicles/vehicle-fields";
import { onboardingSchema } from "@/lib/validation";

export function OnboardingForm({ defaultName, defaultPhone }: { defaultName: string; defaultPhone: string }) {
  const router = useRouter();
  const [addVehicle, setAddVehicle] = useState(true);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const payload = {
      full_name: fd.get("full_name"),
      phone: fd.get("phone"),
      accept_terms: fd.get("accept_terms") === "on" ? true : undefined,
      vehicle: addVehicle ? readVehicle(fd, "v_") : undefined,
    };
    const parsed = onboardingSchema.safeParse(payload);
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const issue of parsed.error.issues) errs[String(issue.path.at(-1))] ??= issue.message;
      setErrors(errs);
      return;
    }
    setErrors({});
    setLoading(true);
    const res = await fetch("/api/onboarding", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    setLoading(false);
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      toast.error(body?.error?.message ?? "Could not save. Please try again.");
      return;
    }
    toast.success("You're all set");
    router.replace("/explore");
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-8" noValidate>
      <section className="space-y-4">
        <h2 className="font-display text-3xl font-extrabold leading-none">About you</h2>
        <Field label="Full name" htmlFor="full_name" error={errors.full_name}>
          <Input id="full_name" name="full_name" autoComplete="name" defaultValue={defaultName} required />
        </Field>
        <Field label="Mobile number" htmlFor="phone" error={errors.phone} hint="Shared with your host only after a confirmed booking.">
          <Input id="phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="98765 43210" defaultValue={defaultPhone} required />
        </Field>
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-3xl font-extrabold leading-none">Your vehicle</h2>
          <button type="button" className="text-sm text-muted-foreground underline cursor-pointer" onClick={() => setAddVehicle((v) => !v)}>
            {addVehicle ? "I'll add it later" : "Add a vehicle"}
          </button>
        </div>
        {addVehicle ? (
          <VehicleFields prefix="v_" errors={errors} />
        ) : (
          <p className="text-sm text-muted-foreground">You'll need a vehicle before booking, so we can check it fits.</p>
        )}
      </section>

      <div className="space-y-1">
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="accept_terms" className="mt-0.5 size-4 accent-[var(--accent)]" />
          <span>
            I accept the <Link href="/legal/terms" target="_blank" className="underline">Terms</Link> and{" "}
            <Link href="/legal/privacy" target="_blank" className="underline">Privacy Policy</Link>.
          </span>
        </label>
        {errors.accept_terms && <p role="alert" className="text-xs text-destructive">{errors.accept_terms}</p>}
      </div>

      <Button type="submit" size="lg" className="w-full" loading={loading}>Continue</Button>
    </form>
  );
}
