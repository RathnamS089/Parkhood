"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Check, CircleAlert, Eye, EyeOff, MailCheck, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { isMockMode } from "@shared/driver/config";
import type { Session } from "@shared/driver/types";
import { features } from "@shared/lib/env";
import { useSession } from "@/driver/hooks/session";
import { GoogleCancelled, preloadFirebaseGoogle } from "@/lib/firebase-google";
import { safeNext } from "@/driver/lib/nav";
import { forgotSchema, loginSchema, onboardingSchema, registerSchema, resetSchema } from "@/driver/schemas";
import { authService, errorMessage, mockOpenResetLink } from "@/driver/services";
import { checkPassword, generatePassword } from "@shared/lib/password";
import { cn } from "@/lib/utils";
import { AffixInput, Button, CheckRow, Field, Input, MockBadge, Notice } from "../ui";

/**
 * "Continue with Google" is always the real Google sign-in (Firebase popup).
 * It shows when Google sign-in is set up, and in mock mode, where a missing
 * Firebase setup explains itself on press instead of faking a sign-in.
 */
const showGoogle = isMockMode || features.googleAuth;

function GoogleButton({ next, label = "Continue with Google", onStart, onFail, onSignedIn }: { next: string; label?: string; onStart?: () => void; onFail?: () => void; onSignedIn: (s: Session) => void }) {
  const [busy, setBusy] = useState(false);
  // Load Firebase before the click: a popup opened after a slow download gets blocked.
  useEffect(() => { if (features.firebaseGoogle) preloadFirebaseGoogle().catch(() => {}); }, []);
  if (!showGoogle) return null;
  return (
    <Button type="button" variant="outline" block size="lg" loading={busy} onClick={async () => {
      setBusy(true);
      onStart?.();
      try {
        const s = await authService.signInWithGoogle(next);
        if (s) onSignedIn(s); // null: the browser is on its way to Google
        else return;
      } catch (e) {
        onFail?.();
        if (!(e instanceof GoogleCancelled)) toast.error(errorMessage(e));
      }
      setBusy(false);
    }}>
      {!busy && <svg viewBox="0 0 24 24" className="size-[18px]" aria-hidden><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z" /><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z" /><path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1z" /><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z" /></svg>}
      {label}
    </Button>
  );
}

function Or({ children = "or" }: { children?: string }) {
  if (!showGoogle) return null;
  return <div className="flex items-center gap-3 text-[13px] text-muted-foreground"><span className="h-px flex-1 bg-border" />{children}<span className="h-px flex-1 bg-border" /></div>;
}

/** Title and one line under it, the same on every account screen. */
function AuthHeading({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div>
      <h1 className="text-[32px] font-bold leading-tight tracking-[-0.025em]">{title}</h1>
      {children && <p className="mt-2 text-[17px] leading-snug text-muted-foreground">{children}</p>}
    </div>
  );
}

function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return <p role="alert" className="flex items-start gap-2 rounded-xl bg-destructive/8 p-3 text-sm text-destructive"><CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{message}</p>;
}

function PasswordInput({ id, show, onToggle, ...p }: React.InputHTMLAttributes<HTMLInputElement> & { show: boolean; onToggle: () => void }) {
  return (
    <div className="relative">
      <Input id={id} type={show ? "text" : "password"} className="pr-14" {...p} />
      <button type="button" onClick={onToggle} className="absolute right-1.5 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground" aria-label={show ? "Hide password" : "Show password"} aria-pressed={show}>{show ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}</button>
    </div>
  );
}

/** The password rules as a checklist that ticks itself off while you type. */
function PasswordRules({ password, email, name }: { password: string; email?: string; name?: string }) {
  const c = checkPassword(password ?? "", { email, name });
  return (
    <ul className="grid gap-1.5 text-[13px] sm:grid-cols-2" aria-label="Password rules">
      {c.rules.map((r) => (
        <li key={r.id} className={cn("flex items-start gap-2 transition-colors", r.met ? "text-accent-text" : "text-muted-foreground")}>
          <span aria-hidden className={cn("mt-px grid size-4 shrink-0 place-items-center rounded-full transition-colors", r.met ? "bg-accent text-accent-foreground" : "shadow-[inset_0_0_0_1.5px_var(--input)]")}>{r.met && <Check className="size-2.5" strokeWidth={3.5} />}</span>
          <span>{r.label}<span className="sr-only">{r.met ? ", done" : ", not yet"}</span></span>
        </li>
      ))}
    </ul>
  );
}

/* Login -------------------------------------------------------------------- */
/** Admins who sign in without a destination land in the admin space. */
const landing = (u: { roles?: string[] }, next: string) => (next === "/" && u.roles?.includes("admin") ? "/admin" : next);

/** After any sign-in: onboarding first if it isn't done, else where they were going. */
function useAfterSignIn(next: string) {
  const router = useRouter();
  return (s: Session) => {
    toast.success(`Welcome${s.user.onboarded_at ? " back" : ""}${s.user.full_name ? `, ${s.user.full_name.split(" ")[0]}` : ""}`);
    const to = landing(s.user, next);
    router.replace(s.user.onboarded_at ? to : `/onboarding?next=${encodeURIComponent(to)}`);
    router.refresh();
  };
}

/** Why the last sign-in link didn't work (set by /auth/confirm and /auth/callback). */
const LINK_ERRORS: Record<string, string> = {
  link_expired: "That link has expired or was already used. Sign in below, or ask for a new link.",
  other_device: "Open the link in the browser you signed up in, or just sign in below.",
  access_denied: "Sign-in was cancelled.",
  auth: "That sign-in link didn't work. Try signing in again.",
};

export function LoginScreen() {
  const router = useRouter();
  const sp = useSearchParams();
  const next = safeNext(sp.get("next"));
  const { session, loading } = useSession();
  const [show, setShow] = useState(false);
  const afterSignIn = useAfterSignIn(next);
  const linkError = LINK_ERRORS[sp.get("error") ?? ""];
  // Set while a sign-in on this page is finishing, so the session update doesn't race its redirect.
  const [signingIn, setSigningIn] = useState(false);
  const form = useForm<z.infer<typeof loginSchema>>({ resolver: zodResolver(loginSchema), mode: "onTouched", defaultValues: { email: "", password: "" } });
  useEffect(() => {
    if (loading || !session || signingIn) return;
    const to = landing(session.user, next);
    router.replace(session.user.onboarded_at ? to : `/onboarding?next=${encodeURIComponent(to)}`);
  }, [loading, session, signingIn, next, router]);
  const finish = (s: Session) => { setSigningIn(true); afterSignIn(s); };
  const submit = form.handleSubmit(async (v) => {
    try {
      setSigningIn(true);
      finish(await authService.signIn(v.email, v.password));
    } catch (e) {
      setSigningIn(false);
      form.setError("root", { message: errorMessage(e) });
    }
  });
  const e = form.formState.errors;
  return (
    <div className="space-y-7">
      <AuthHeading title="Sign in" />
      {linkError && <Notice tone="warning" title="Couldn't sign you in">{linkError}</Notice>}
      {isMockMode && (
        <Notice tone="mock" title="Demo mode">
          Accounts live in this browser only.{" "}
          <button type="button" className="font-medium text-foreground underline underline-offset-2" onClick={() => { form.setValue("email", "driver@parkfee.dev"); form.setValue("password", "ParkFee2026"); void submit(); }}>Sign in with the demo account</button>
          <span className="block">driver@parkfee.dev / ParkFee2026</span>
          <span className="mt-1 block">Operations team: <button type="button" className="font-medium text-foreground underline underline-offset-2" onClick={() => { form.setValue("email", "admin@parkfee.dev"); form.setValue("password", "ParkFee2026"); void submit(); }}>sign in as admin</button></span>
        </Notice>
      )}
      <GoogleButton next={next} onStart={() => setSigningIn(true)} onFail={() => setSigningIn(false)} onSignedIn={finish} />
      <Or />
      <form onSubmit={submit} className="space-y-5" noValidate>
        <Field label="Email" htmlFor="email" error={e.email?.message}><Input id="email" type="email" autoComplete="email" inputMode="email" placeholder="you@example.com" aria-invalid={!!e.email} {...form.register("email")} /></Field>
        <div className="space-y-2">
          <Field label="Password" htmlFor="password" error={e.password?.message}><PasswordInput id="password" autoComplete="current-password" show={show} onToggle={() => setShow(!show)} aria-invalid={!!e.password} {...form.register("password")} /></Field>
          <div className="flex justify-end"><Link href="/forgot-password" className="text-[13px] font-medium text-accent-text hover:underline">Forgot password?</Link></div>
        </div>
        <FormError message={e.root?.message} />
        <Button type="submit" block size="lg" loading={form.formState.isSubmitting}>Sign in</Button>
      </form>
      <p className="text-center text-sm text-muted-foreground">New to ParkFee? <Link href={`/register${next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-semibold text-accent-text hover:underline">Create an account</Link></p>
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
  const afterSignIn = useAfterSignIn(next);
  const form = useForm<z.input<typeof registerSchema>, unknown, z.output<typeof registerSchema>>({ resolver: zodResolver(registerSchema), mode: "onTouched", defaultValues: { full_name: "", email: "", password: "" } });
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
  const touched = form.formState.touchedFields;
  // The button wakes up once every field has something in it (errors still show on press).
  const filled = !!name?.trim() && !!email?.trim() && !!pw;
  if (sent) return (
    <div className="space-y-5">
      <span className="grid size-12 place-items-center rounded-2xl bg-accent-soft text-accent-text"><MailCheck className="size-6" /></span>
      <AuthHeading title="Check your email">We sent a confirmation link to <strong className="font-semibold text-foreground">{sent}</strong>. Open it on this device to finish signing up.</AuthHeading>
      <Button asChild variant="outline" size="lg"><Link href="/login">Back to sign in</Link></Button>
    </div>
  );
  return (
    <div className="space-y-7">
      <AuthHeading title="Create your account" />
      <GoogleButton next={`/onboarding?next=${encodeURIComponent(next)}`} label="Sign up with Google" onSignedIn={afterSignIn} />
      <Or />
      <form onSubmit={submit} className="space-y-5" noValidate>
        <Field label="Full name" htmlFor="name" error={e.full_name?.message}>
          <Input id="name" autoComplete="name" placeholder="As on your licence" aria-invalid={!!e.full_name} {...form.register("full_name")} />
        </Field>
        <Field label="Email" htmlFor="email" error={e.email?.message} valid={!!touched.email && !e.email && !!email}>
          <Input id="email" type="email" autoComplete="email" inputMode="email" placeholder="you@example.com" aria-invalid={!!e.email} {...form.register("email")} />
        </Field>
        <div className="space-y-3">
          <Field label="Password" htmlFor="password" error={e.password?.message}>
            <PasswordInput id="password" autoComplete="new-password" show={show} onToggle={() => setShow(!show)} aria-invalid={!!e.password} aria-describedby="pw-rules" {...form.register("password")} />
          </Field>
          <div id="pw-rules" className="space-y-3 rounded-xl bg-[var(--field)] p-3.5">
            <PasswordRules password={pw} email={email} name={name} />
            <button type="button" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-accent-text hover:underline" onClick={() => { form.setValue("password", generatePassword(), { shouldValidate: true, shouldTouch: true }); setShow(true); }}><Sparkles className="size-3.5" />Suggest a strong password</button>
          </div>
        </div>
        <FormError message={e.root?.message} />
        <Button type="submit" block size="lg" disabled={!filled} loading={form.formState.isSubmitting}>Create account</Button>
        <p className="text-center text-[13px] leading-relaxed text-muted-foreground">By creating an account you agree to the <Link href="/legal/terms" className="text-foreground underline underline-offset-2">Terms</Link> and <Link href="/legal/privacy" className="text-foreground underline underline-offset-2">Privacy Policy</Link>.</p>
      </form>
      <p className="text-center text-sm text-muted-foreground">Already have an account? <Link href="/login" className="font-semibold text-accent-text hover:underline">Sign in</Link></p>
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
      <span className="grid size-12 place-items-center rounded-2xl bg-accent-soft text-accent-text"><MailCheck className="size-6" /></span>
      <AuthHeading title="Check your inbox">If an account exists for <strong className="font-semibold text-foreground">{done.email}</strong>, a reset link is on its way.</AuthHeading>
      {done.mockUrl && <Notice tone="mock" title="Mock mode: no email was sent"><Link href={done.mockUrl} className="font-medium underline">Open the reset link</Link></Notice>}
      <Button asChild variant="outline" size="lg"><Link href="/login">Back to sign in</Link></Button>
    </div>
  );
  return (
    <form onSubmit={submit} className="space-y-7" noValidate>
      <AuthHeading title="Reset your password">We&rsquo;ll email you a link.</AuthHeading>
      <Field label="Email" htmlFor="email" error={form.formState.errors.email?.message ?? form.formState.errors.root?.message}><Input id="email" type="email" autoComplete="email" inputMode="email" placeholder="you@example.com" {...form.register("email")} /></Field>
      <Button type="submit" block size="lg" loading={form.formState.isSubmitting}>Send reset link</Button>
      <p className="text-center text-sm"><Link href="/login" className="font-medium text-accent-text hover:underline">Back to sign in</Link></p>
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
    <form onSubmit={submit} className="space-y-6" noValidate>
      <div><AuthHeading title="Choose a new password" />{mockEmail && <MockBadge className="mt-3">Mock reset for {mockEmail}</MockBadge>}</div>
      <Field label="New password" htmlFor="password" error={e.password?.message}><PasswordInput id="password" autoComplete="new-password" show={show} onToggle={() => setShow(!show)} {...form.register("password")} /></Field>
      <div className="rounded-xl bg-[var(--field)] p-3.5"><PasswordRules password={form.watch("password")} /></div>
      <Field label="Confirm password" htmlFor="confirm" error={e.confirm?.message}><Input id="confirm" type={show ? "text" : "password"} autoComplete="new-password" {...form.register("confirm")} /></Field>
      <FormError message={e.root?.message} />
      <Button type="submit" block size="lg" loading={form.formState.isSubmitting}>Update password</Button>
    </form>
  );
}

/* Onboarding ------------------------------------------------------------------ */
/** "98450 12345" from whatever was typed or pasted (+91, a leading 0, spaces, dashes). */
function formatPhoneInput(v: string) {
  let d = v.replace(/\D/g, "");
  if (d.length > 10 && d.startsWith("91")) d = d.slice(2);
  if (d.startsWith("0")) d = d.slice(1);
  d = d.slice(0, 10);
  return d.length > 5 ? `${d.slice(0, 5)} ${d.slice(5)}` : d;
}

/** Where you are in getting set up: three steps, the current one filled in. */
export function SetupSteps({ step }: { step: 1 | 2 | 3 }) {
  const steps = ["Your details", "Your vehicle", "Find parking"];
  return (
    <div>
      <p className="text-[13px] font-medium text-muted-foreground">Step {step} of {steps.length}<span className="text-foreground">: {steps[step - 1]}</span></p>
      <ol className="mt-2.5 grid grid-cols-3 gap-1.5" aria-label="Setup steps">
        {steps.map((s, i) => (
          <li key={s} aria-current={i + 1 === step ? "step" : undefined} className={cn("h-1.5 rounded-full", i + 1 <= step ? "bg-primary" : "bg-[var(--field)] shadow-[inset_0_0_0_1px_var(--field-line)]")}><span className="sr-only">{s}{i + 1 < step ? ", done" : i + 1 === step ? ", current step" : ""}</span></li>
        ))}
      </ol>
    </div>
  );
}

export function OnboardingScreen() {
  const router = useRouter();
  const sp = useSearchParams();
  const next = safeNext(sp.get("next"));
  const { session, loading } = useSession();
  const form = useForm<z.input<typeof onboardingSchema>, unknown, z.output<typeof onboardingSchema>>({ resolver: zodResolver(onboardingSchema), mode: "onTouched", defaultValues: { full_name: "", phone: "", accepted_terms: false as unknown as true } });
  // Set once this form is submitted, so the session update it causes doesn't skip the vehicle step.
  const [finishing, setFinishing] = useState(false);
  useEffect(() => {
    if (loading || finishing) return;
    if (!session) router.replace(`/login?next=${encodeURIComponent(`/onboarding?next=${next}`)}`);
    else if (session.user.onboarded_at) router.replace(next);
    else form.reset({ full_name: session.user.full_name ?? "", phone: formatPhoneInput((session.user.phone ?? "").replace(/^\+91/, "")), accepted_terms: false as unknown as true });
  }, [loading, finishing, session, next, router, form]);
  const submit = form.handleSubmit(async (v) => {
    setFinishing(true);
    try {
      await authService.completeOnboarding(v);
      toast.success("You're all set");
      router.replace(`/vehicles/new?setup=1&next=${encodeURIComponent(next)}`);
    } catch (e) { setFinishing(false); form.setError("root", { message: errorMessage(e) }); }
  });
  const e = form.formState.errors;
  const first = session?.user.full_name?.split(" ")[0];
  return (
    <form onSubmit={submit} className="space-y-7" noValidate>
      <SetupSteps step={1} />
      <AuthHeading title={first ? `Welcome, ${first}` : "Welcome to ParkFee"} />
      <div className="space-y-5">
        <Field label="Full name" htmlFor="ob-name" error={e.full_name?.message}><Input id="ob-name" autoComplete="name" aria-invalid={!!e.full_name} {...form.register("full_name")} /></Field>
        <Field label="Mobile number" htmlFor="ob-phone" error={e.phone?.message} hint="For booking updates by SMS. Owners only ever see it masked.">
          <AffixInput id="ob-phone" prefix="+91" type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="98450 12345" aria-invalid={!!e.phone}
            {...form.register("phone", { onChange: (ev) => form.setValue("phone", formatPhoneInput(ev.target.value)) })} />
        </Field>
      </div>
      <CheckRow error={e.accepted_terms?.message} className="-mx-3" {...form.register("accepted_terms")}>
        I agree to the <Link href="/legal/terms" className="underline underline-offset-2">Terms</Link>, the <Link href="/legal/privacy" className="underline underline-offset-2">Privacy Policy</Link> and each space's house rules.
      </CheckRow>
      <FormError message={e.root?.message} />
      <Button type="submit" block size="lg" loading={form.formState.isSubmitting}>Continue to your vehicle</Button>
    </form>
  );
}
