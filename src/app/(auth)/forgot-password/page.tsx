"use client";
import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/misc";
import { getBrowserClient } from "@/lib/supabase/client";

export default function ForgotPasswordPage() {
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const email = String(new FormData(e.currentTarget).get("email")).trim();
    const { error } = await getBrowserClient().auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
    });
    setLoading(false);
    // Do not reveal whether the email exists; only surface rate limits etc.
    if (error && error.status === 429) return setError("Too many requests. Try again in a minute.");
    setSent(true);
  }

  return (
    <div className="space-y-6">
      <h1 className="font-display text-5xl font-black leading-[0.9]">Reset your password</h1>
      {sent ? (
        <Notice title="Check your email">If an account exists for that address, a reset link is on its way.</Notice>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4">
          <Field label="Email" htmlFor="email" error={error ?? undefined}>
            <Input id="email" name="email" type="email" autoComplete="email" required />
          </Field>
          <Button type="submit" className="w-full" loading={loading}>Send reset link</Button>
        </form>
      )}
      <Link href="/login" className="block text-center text-sm text-muted-foreground hover:text-foreground">Back to sign in</Link>
    </div>
  );
}
