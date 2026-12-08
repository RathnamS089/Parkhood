"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/misc";
import { getBrowserClient } from "@/lib/supabase/client";
import { checkPassword } from "@/lib/password";
import { PasswordField } from "./password-field";
import { GoogleButton } from "./google-button";

export function SignupForm({ next, googleEnabled }: { next: string; googleEnabled: boolean }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [who, setWho] = useState({ name: "", email: "" });

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const name = String(fd.get("name")).trim();
    const email = String(fd.get("email")).trim();
    const pw = checkPassword(String(fd.get("password") ?? ""), { name, email });
    const errs: Record<string, string> = {};
    if (name.length < 2) errs.name = "Enter your full name";
    if (!/^\S+@\S+\.\S+$/.test(email)) errs.email = "Enter a valid email";
    if (!pw.ok) errs.password = pw.message ?? "Choose a stronger password";
    if (!fd.get("terms")) errs.terms = "Please accept the Terms and Privacy Policy";
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setLoading(true);
    const { data, error } = await getBrowserClient().auth.signUp({
      email,
      password: String(fd.get("password")),
      options: {
        data: { full_name: name },
        emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/onboarding")}`,
      },
    });
    setLoading(false);
    if (error) return setErrors({ form: error.message });
    if (data.session) {
      router.replace("/onboarding");
      router.refresh();
    } else {
      setSentTo(email);
    }
  }

  if (sentTo) {
    return (
      <Notice title="Check your email">
        We sent a verification link to <strong>{sentTo}</strong>. Open it on this device to finish creating your account.
      </Notice>
    );
  }

  return (
    <div className="space-y-5">
      {googleEnabled && (
        <>
          <GoogleButton next="/onboarding" />
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
          </div>
        </>
      )}
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field label="Full name" htmlFor="name" error={errors.name}>
          <Input id="name" name="name" autoComplete="name" required aria-invalid={!!errors.name} onChange={(e) => setWho((w) => ({ ...w, name: e.target.value }))} />
        </Field>
        <Field label="Email" htmlFor="email" error={errors.email}>
          <Input id="email" name="email" type="email" autoComplete="email" required aria-invalid={!!errors.email} onChange={(e) => setWho((w) => ({ ...w, email: e.target.value }))} />
        </Field>
        <PasswordField error={errors.password} context={who} />
        <div className="space-y-1">
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="terms" className="mt-0.5 size-4 accent-[var(--accent)]" />
            <span>
              I agree to the <Link href="/legal/terms" className="underline" target="_blank">Terms</Link> and{" "}
              <Link href="/legal/privacy" className="underline" target="_blank">Privacy Policy</Link>.
            </span>
          </label>
          {errors.terms && <p role="alert" className="text-xs text-destructive">{errors.terms}</p>}
        </div>
        {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
        <Button type="submit" className="w-full" loading={loading}>Create account</Button>
        <p className="text-center text-sm text-muted-foreground">
          Already have an account? <Link href={`/login?next=${encodeURIComponent(next)}`} className="font-medium text-accent-text">Sign in</Link>
        </p>
      </form>
    </div>
  );
}
