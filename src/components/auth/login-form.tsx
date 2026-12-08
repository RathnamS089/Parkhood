"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { getBrowserClient } from "@/lib/supabase/client";
import { GoogleButton } from "./google-button";
import { PhoneOtpForm } from "./phone-otp-form";

export function LoginForm({ next, googleEnabled, phoneEnabled }: { next: string; googleEnabled: boolean; phoneEnabled: boolean }) {
  const router = useRouter();
  const [method, setMethod] = useState<"email" | "phone">("email");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    setLoading(true);
    const { error } = await getBrowserClient().auth.signInWithPassword({
      email: String(fd.get("email")).trim(),
      password: String(fd.get("password")),
    });
    setLoading(false);
    if (error) {
      setError(error.message === "Email not confirmed" ? "Please verify your email first. Check your inbox for the link." : "Email or password is incorrect.");
      return;
    }
    toast.success("Welcome back");
    router.replace(next);
    router.refresh();
  }

  return (
    <div className="space-y-5">
      {googleEnabled && (
        <>
          <GoogleButton next={next} />
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
          </div>
        </>
      )}
      {phoneEnabled && (
        <div role="tablist" className="grid grid-cols-2 rounded-md border p-0.5 text-sm">
          {(["email", "phone"] as const).map((m) => (
            <button key={m} role="tab" aria-selected={method === m} type="button" onClick={() => setMethod(m)}
              className={`h-9 rounded-[calc(var(--radius)-6px)] cursor-pointer ${method === m ? "bg-muted font-medium" : "text-muted-foreground"}`}>
              {m === "email" ? "Email" : "Mobile OTP"}
            </button>
          ))}
        </div>
      )}
      {method === "phone" ? (
        <PhoneOtpForm next={next} />
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <Field label="Email" htmlFor="email">
            <Input id="email" name="email" type="email" autoComplete="email" required />
          </Field>
          <Field label="Password" htmlFor="password">
            <Input id="password" name="password" type="password" autoComplete="current-password" required />
          </Field>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" className="w-full" loading={loading}>Sign in</Button>
          <div className="flex justify-between text-sm">
            <Link href="/forgot-password" className="text-muted-foreground hover:text-foreground">Forgot password?</Link>
            <Link href={`/signup?next=${encodeURIComponent(next)}`} className="font-medium text-accent-text">Create account</Link>
          </div>
        </form>
      )}
    </div>
  );
}
