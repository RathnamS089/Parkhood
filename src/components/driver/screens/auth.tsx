"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Check, Eye, EyeOff, MailCheck, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { isMockMode } from "@/driver/config";
import { useSession } from "@/driver/hooks/session";
import { safeNext } from "@/driver/lib/nav";
import { forgotSchema, loginSchema, onboardingSchema, registerSchema, resetSchema } from "@/driver/schemas";
import { authService, errorMessage, mockOpenResetLink } from "@/driver/services";
import { checkPassword, generatePassword, STRENGTH_LABELS } from "@/lib/password";
import { cn } from "@/lib/utils";
import { Button, Field, Input, MockBadge, Notice } from "../ui";

function GoogleButton({ next }: { next: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button type="button" variant="outline" block size="lg" loading={busy} onClick={async () => { setBusy(true); try { await authService.signInWithGoogle(next); } catch (e) { toast.error(errorMessage(e)); setBusy(false); } }}>
      <svg viewBox="0 0 24 24" className="size-4" aria-hidden><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z" /><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z" /><path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1z" /><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z" /></svg>
      Continue with Google{isMockMode && " (mock)"}
    </Button>
  );
}

function Or() {
  return <div className="flex items-center gap-3 text-xs text-muted-foreground"><span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" /></div>;
}

function PasswordInput({ id, show, onToggle, ...p }: React.InputHTMLAttributes<HTMLInputElement> & { show: boolean; onToggle: () => void }) {
  return (
    <div className="relative">
      <Input id={id} type={show ? "text" : "password"} className="pr-12" {...p} />
      <button type="button" onClick={onToggle} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-muted-foreground hover:bg-muted" aria-label={show ? "Hide password" : "Show password"}>{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
    </div>
  );
}

function StrengthMeter({ password, email, name }: { password: string; email?: string; name?: string }) {
  if (!password) return null;
  const c = checkPassword(password, { email, name });
  return (
    <div className="space-y-1.5" aria-live="polite">
      <div className="flex gap-1">{[0, 1, 2, 3].map((i) => <span key={i} className={cn("h-1.5 flex-1 rounded-full", i < c.score ? (c.score >= 3 ? "bg-primary" : c.score === 2 ? "bg-amber-500" : "bg-destructive") : "bg-muted")} />)}</div>
      <p className="text-xs text-muted-foreground">{STRENGTH_LABELS[c.score]}{c.message ? ` · ${c.message}` : ""}</p>
    </div>
  );
}

/* Login -------------------------------------------------------------------- */
export function LoginScreen() {
  const router = useRouter();
  const sp = useSearchParams();
  const next = safeNext(sp.get("next"));
  const { session, loading } = useSession();
  const [show, setShow] = useState(false);
  const form = useForm<z.infer<typeof loginSchema>>({ resolver: zodResolver(loginSchema), defaultValues: { email: "", password: "" } });
  useEffect(() => { if (!loading && session) router.replace(next); }, [loading, session, next, router]);
  const submit = form.handleSubmit(async (v) => {
    try {
      const s = await authService.signIn(v.email, v.password);
      toast.success(`Welcome back${s.user.full_name ? `, ${s.user.full_name.split(" ")[0]}` : ""}`);
      router.replace(s.user.onboarded_at ? next : `/onboarding?next=${encodeURIComponent(next)}`);
      router.refresh();
    } catch (e) {
      form.setError("root", { message: errorMessage(e) });
    }
  });
  const e = form.formState.errors;
  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-semibold tracking-tight">Sign in</h1><p className="mt-1 text-sm text-muted-foreground">Book private parking near where you're going.</p></div>
      {isMockMode && (
        <Notice tone="mock" title="Mock sign-in">
          Accounts live in this browser only. Demo: <button type="button" className="font-mono underline" onClick={() => { form.setValue("email", "driver@parkfee.dev"); form.setValue("password", "ParkFee2026"); }}>driver@parkfee.dev / ParkFee2026</button>
        </Notice>
      )}
      <GoogleButton next={next} />
      <Or />
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Email" htmlFor="email" error={e.email?.message}><Input id="email" type="email" autoComplete="email" inputMode="email" aria-invalid={!!e.email} {...form.register("email")} /></Field>
        <Field label="Password" htmlFor="password" error={e.password?.message}><PasswordInput id="password" autoComplete="current-password" show={show} onToggle={() => setShow(!show)} aria-invalid={!!e.password} {...form.register("password")} /></Field>
        <div className="flex justify-end"><Link href="/forgot-password" className="text-sm font-medium text-accent-text">Forgot password?</Link></div>
        {e.root && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200">{e.root.message}</p>}
        <Button type="submit" block size="lg" loading={form.formState.isSubmitting}>Sign in</Button>
      </form>
      <p className="text-center text-sm text-muted-foreground">New to ParkFee? <Link href={`/register${next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-semibold text-accent-text">Create an account</Link></p>
    </div>
  );
}

/* Register ------------------------------------------------------------------ */
export function RegisterScreen() {
  const router = useRouter();
  const sp = useSearchParams();
  const next = safeNext(sp.get("next"));
  const [show, setShow] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const form = useForm<z.input<typeof registerSchema>, unknown, z.output<typeof registerSchema>>({ resolver: zodResolver(registerSchema), defaultValues: { full_name: "", email: "", password: "", accept: false as unknown as true } });
  const [pw, email, name] = form.watch(["password", "email", "full_name"]);
  const submit = form.handleSubmit(async (v) => {
    try {
      const r = await authService.signUp({ full_name: v.full_name, email: v.email, password: v.password });
      if (r.needsEmailConfirmation) { setSent(v.email); return; }
      toast.success("Account created");
      router.replace(`/onboarding?next=${encodeURIComponent(next)}`);
    } catch (e) {
      form.setError("root", { message: errorMessage(e) });
    }
  });
  const e = form.formState.errors;
  if (sent) return (
    <div className="space-y-4 text-center">
      <MailCheck className="mx-auto size-12 text-accent-text" />
      <h1 className="text-2xl font-semibold">Check your email</h1>
      <p className="text-sm text-muted-foreground">We sent a confirmation link to <strong>{sent}</strong>. Open it on this device to finish signing up.</p>
      <Button asChild variant="outline"><Link href="/login">Back to sign in</Link></Button>
    </div>
  );
  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-semibold tracking-tight">Create your account</h1><p className="mt-1 text-sm text-muted-foreground">Takes a minute. You can add your vehicle next.</p></div>
      <GoogleButton next={`/onboarding?next=${encodeURIComponent(next)}`} />
      <Or />
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Full name" htmlFor="name" error={e.full_name?.message}><Input id="name" autoComplete="name" aria-invalid={!!e.full_name} {...form.register("full_name")} /></Field>
        <Field label="Email" htmlFor="email" error={e.email?.message}><Input id="email" type="email" autoComplete="email" inputMode="email" aria-invalid={!!e.email} {...form.register("email")} /></Field>
        <Field label="Password" htmlFor="password" error={e.password?.message}>
          <PasswordInput id="password" autoComplete="new-password" show={show} onToggle={() => setShow(!show)} aria-invalid={!!e.password} {...form.register("password")} />
        </Field>
        <div className="flex items-center justify-between gap-2">
          <StrengthMeter password={pw} email={email} name={name} />
          <button type="button" className="ml-auto inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent-text" onClick={() => { form.setValue("password", generatePassword(), { shouldValidate: true }); setShow(true); }}><Sparkles className="size-3.5" />Suggest one</button>
        </div>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-5 accent-[var(--primary)]" {...form.register("accept")} />
          <span>I agree to the <Link href="/legal/terms" className="underline">Terms</Link> and <Link href="/legal/privacy" className="underline">Privacy Policy</Link>.</span>
        </label>
        {e.accept && <p role="alert" className="text-sm text-destructive">{e.accept.message}</p>}
        {e.root && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200">{e.root.message}</p>}
        <Button type="submit" block size="lg" loading={form.formState.isSubmitting}>Create account</Button>
      </form>
      <p className="text-center text-sm text-muted-foreground">Already have an account? <Link href="/login" className="font-semibold text-accent-text">Sign in</Link></p>
    </div>
  );
}

/* Forgot password ------------------------------------------------------------- */
export function ForgotPasswordScreen() {
  const [done, setDone] = useState<{ email: string; mockUrl?: string } | null>(null);
  const form = useForm<z.infer<typeof forgotSchema>>({ resolver: zodResolver(forgotSchema), defaultValues: { email: "" } });
  const submit = form.handleSubmit(async (v) => {
    try { const r = await authService.sendPasswordReset(v.email); setDone({ email: v.email, mockUrl: r.mockResetUrl }); } catch (e) { form.setError("root", { message: errorMessage(e) }); }
  });
  if (done) return (
    <div className="space-y-4">
      <MailCheck className="size-10 text-accent-text" />
      <h1 className="text-2xl font-semibold">Check your inbox</h1>
      <p className="text-sm text-muted-foreground">If an account exists for <strong>{done.email}</strong>, a reset link is on its way.</p>
      {done.mockUrl && <Notice tone="mock" title="Mock mode: no email was sent"><Link href={done.mockUrl} className="font-medium underline">Open the reset link</Link></Notice>}
      <Button asChild variant="outline"><Link href="/login">Back to sign in</Link></Button>
    </div>
  );
  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <div><h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1><p className="mt-1 text-sm text-muted-foreground">We'll email you a link to choose a new one.</p></div>
      <Field label="Email" htmlFor="email" error={form.formState.errors.email?.message ?? form.formState.errors.root?.message}><Input id="email" type="email" autoComplete="email" {...form.register("email")} /></Field>
      <Button type="submit" block size="lg" loading={form.formState.isSubmitting}>Send reset link</Button>
      <p className="text-center text-sm"><Link href="/login" className="text-accent-text">Back to sign in</Link></p>
    </form>
  );
}

/* Reset password -------------------------------------------------------------- */
export function ResetPasswordScreen() {
  const router = useRouter();
  const sp = useSearchParams();
  const mockEmail = sp.get("mock");
  const [show, setShow] = useState(false);
  const [ready, setReady] = useState(!mockEmail);
  useEffect(() => { if (mockEmail && isMockMode) setReady(mockOpenResetLink(mockEmail)); }, [mockEmail]);
  const form = useForm<z.infer<typeof resetSchema>>({ resolver: zodResolver(resetSchema), defaultValues: { password: "", confirm: "" } });
  const submit = form.handleSubmit(async (v) => {
    try { await authService.updatePassword(v.password); toast.success("Password updated"); router.replace("/"); } catch (e) { form.setError("root", { message: errorMessage(e) }); }
  });
  const e = form.formState.errors;
  if (!ready) return <Notice tone="warning" title="This reset link isn't valid">Request a new one from <Link href="/forgot-password" className="underline">Forgot password</Link>.</Notice>;
  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <div><h1 className="text-2xl font-semibold tracking-tight">Choose a new password</h1>{mockEmail && <MockBadge className="mt-2">Mock reset for {mockEmail}</MockBadge>}</div>
      <Field label="New password" htmlFor="password" error={e.password?.message}><PasswordInput id="password" autoComplete="new-password" show={show} onToggle={() => setShow(!show)} {...form.register("password")} /></Field>
      <StrengthMeter password={form.watch("password")} />
      <Field label="Confirm password" htmlFor="confirm" error={e.confirm?.message}><Input id="confirm" type={show ? "text" : "password"} autoComplete="new-password" {...form.register("confirm")} /></Field>
      {e.root && <p role="alert" className="text-sm text-destructive">{e.root.message}</p>}
      <Button type="submit" block size="lg" loading={form.formState.isSubmitting}>Update password</Button>
    </form>
  );
}

/* Onboarding ------------------------------------------------------------------ */
export function OnboardingScreen() {
  const router = useRouter();
  const sp = useSearchParams();
  const next = safeNext(sp.get("next"));
  const { session, loading } = useSession();
  const form = useForm<z.input<typeof onboardingSchema>, unknown, z.output<typeof onboardingSchema>>({ resolver: zodResolver(onboardingSchema), defaultValues: { full_name: "", phone: "", accepted_terms: false as unknown as true } });
  // Set once this form is submitted, so the session update it causes doesn't skip the vehicle step.
  const [finishing, setFinishing] = useState(false);
  useEffect(() => {
    if (loading || finishing) return;
    if (!session) router.replace(`/login?next=${encodeURIComponent(`/onboarding?next=${next}`)}`);
    else if (session.user.onboarded_at) router.replace(next);
    else form.reset({ full_name: session.user.full_name ?? "", phone: session.user.phone ?? "", accepted_terms: false as unknown as true });
  }, [loading, finishing, session, next, router, form]);
  const submit = form.handleSubmit(async (v) => {
    setFinishing(true);
    try {
      await authService.completeOnboarding(v);
      toast.success("You're all set");
      router.replace(`/vehicles/new?next=${encodeURIComponent(next)}`);
    } catch (e) { setFinishing(false); form.setError("root", { message: errorMessage(e) }); }
  });
  const e = form.formState.errors;
  const steps = ["Your details", "Add a vehicle", "Find parking"];
  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      <ol className="flex gap-2 text-xs">{steps.map((s, i) => <li key={s} className={cn("flex flex-1 items-center gap-1.5 rounded-full px-3 py-1.5", i === 0 ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>{i === 0 ? <span>1</span> : <Check className="size-3 opacity-0" />}{s}</li>)}</ol>
      <div><h1 className="text-2xl font-semibold tracking-tight">Welcome to ParkFee</h1><p className="mt-1 text-sm text-muted-foreground">Owners see your first name and contact you through the app, never directly.</p></div>
      <Field label="Full name" htmlFor="ob-name" error={e.full_name?.message}><Input id="ob-name" autoComplete="name" {...form.register("full_name")} /></Field>
      <Field label="Mobile number" htmlFor="ob-phone" error={e.phone?.message} hint="For booking updates. Shared with owners only as a masked number."><Input id="ob-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="98450 12345" {...form.register("phone")} /></Field>
      <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-0.5 size-5 accent-[var(--primary)]" {...form.register("accepted_terms")} /><span>I agree to the <Link href="/legal/terms" className="underline">Terms</Link>, the <Link href="/legal/privacy" className="underline">Privacy Policy</Link> and each space's house rules.</span></label>
      {e.accepted_terms && <p role="alert" className="text-sm text-destructive">{e.accepted_terms.message}</p>}
      {e.root && <p role="alert" className="text-sm text-destructive">{e.root.message}</p>}
      <Button type="submit" block size="lg" loading={form.formState.isSubmitting}>Continue</Button>
    </form>
  );
}
