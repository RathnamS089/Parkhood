"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { getBrowserClient } from "@/lib/supabase/client";
import { PasswordField } from "@/components/auth/password-field";
import { checkPassword } from "@/lib/password";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const password = String(fd.get("password") ?? "");
    const pw = checkPassword(password);
    if (!pw.ok) return setError(pw.message ?? "Choose a stronger password");
    if (fd.get("password") !== fd.get("confirm")) return setError("Passwords do not match");
    setLoading(true);
    const { error } = await getBrowserClient().auth.updateUser({ password });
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
        <PasswordField label="New password" />
        <Field label="Confirm password" htmlFor="confirm" error={error ?? undefined}>
          <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required />
        </Field>
        <Button type="submit" className="w-full" loading={loading}>Update password</Button>
      </form>
    </div>
  );
}
