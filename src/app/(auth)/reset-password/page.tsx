"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { getBrowserClient } from "@/lib/supabase/client";
import { passwordSchema } from "@/lib/validation";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const pw = passwordSchema.safeParse(fd.get("password"));
    if (!pw.success) return setError(pw.error.issues[0].message);
    if (fd.get("password") !== fd.get("confirm")) return setError("Passwords do not match");
    setLoading(true);
    const { error } = await getBrowserClient().auth.updateUser({ password: pw.data });
    setLoading(false);
    if (error) return setError(error.message.includes("session") ? "Your reset link has expired. Request a new one." : error.message);
    toast.success("Password updated");
    router.replace("/explore");
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <h1 className="font-display text-5xl font-black leading-[0.9]">Choose a new password</h1>
      <form onSubmit={onSubmit} className="space-y-4">
        <Field label="New password" htmlFor="password">
          <Input id="password" name="password" type="password" autoComplete="new-password" required />
        </Field>
        <Field label="Confirm password" htmlFor="confirm" error={error ?? undefined}>
          <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required />
        </Field>
        <Button type="submit" className="w-full" loading={loading}>Update password</Button>
      </form>
    </div>
  );
}
