"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, Bell, CalendarDays, ChevronDown, ChevronRight, CircleHelp, CreditCard, Eye, EyeOff, LogOut, MessageSquare, Settings2, ShieldCheck, Star, UserRound } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { formatDate, formatTime, localDate, type Owner, type Preferences, type Workspace } from "../../lib/owner/domain";
import { newPasswordIssue } from "../../lib/owner/password";
import { authService, googleSignIn, isMock, notificationService, ownerService } from "../../lib/owner/services";
import { GoogleCancelled, preloadGoogle } from "../../lib/owner/firebase";
import type { Run } from "./Dashboard";
import { AvailabilityFields } from "./Parking";
import { Brand, Button, ButtonLink, EmptyState, Field, GoogleMark, InlineMessage, PageTitle, SectionTitle, Toggle, VerificationBadge } from "./ui";

type AuthMode = "login" | "register" | "forgot-password" | "reset-password";
const authHeading = { login: "Welcome back", register: "Create your owner account", "forgot-password": "Reset your password", "reset-password": "Choose a new password" };
const authText = { login: "Sign in to manage your ParkFee spaces.", register: "List your parking and manage bookings in one place.", "forgot-password": "Enter the email on your owner account.", "reset-password": "Use at least 10 characters, including uppercase and lowercase letters and a number." };
const authButton = { login: "Sign in", register: "Create account", "forgot-password": "Send reset link", "reset-password": "Update password" };

export function AuthScreen({ mode, refresh }: { mode: AuthMode; refresh: () => Promise<void> }) {
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const router = useRouter();
  const emailNeeded = mode !== "reset-password";
  const passwordNeeded = mode !== "forgot-password";
  const schema = z.object({
    name: mode === "register" ? z.string().trim().min(2, "Enter your full name.") : z.string(),
    email: emailNeeded ? z.email("Enter a valid email address.") : z.string(),
    password: mode === "login" ? z.string().min(1, "Enter your password.") : z.string().superRefine((password, context) => {
      if (!passwordNeeded) return;
      const issue = newPasswordIssue(password);
      if (issue) context.addIssue({ code: "custom", message: issue });
    }),
  });
  const { register, handleSubmit, formState: { errors } } = useForm({ resolver: zodResolver(schema), defaultValues: { name: "", email: "", password: "" } });
  // Load Firebase before the click: browsers block a popup opened after a download.
  useEffect(() => { if (googleSignIn && (mode === "login" || mode === "register")) preloadGoogle().catch(() => {}); }, [mode]);

  async function submit(action: () => Promise<void>) {
    setError(""); setMessage(""); setWorking(true);
    try { await action(); } catch (issue) { if (!(issue instanceof GoogleCancelled)) setError((issue as Error).message); } finally { setWorking(false); }
  }
  /** Signed in: load the workspace (any problem shows on the next screen, with Retry) and go on. */
  async function enter(to: string) {
    await refresh().catch(() => {});
    router.replace(to);
  }

  return <main className="auth-screen">
    <div className="auth-left">
      <div className="auth-content"><Brand />
        <h1>{authHeading[mode]}</h1><p>{authText[mode]}</p>
        <form className="auth-form" noValidate onSubmit={handleSubmit(values => submit(async () => {
          if (mode === "forgot-password") { setMessage(await authService.reset(values.email) ? "If the account exists, a reset link will arrive by email." : "Email recovery is available when the shared authentication service is connected."); return; }
          if (mode === "reset-password") { await authService.updatePassword(values.password); setMessage("Password updated."); router.replace("/login"); return; }
          if (mode === "register") {
            if (!await authService.register(values.name, values.email, values.password)) { setMessage("Check your email to confirm your owner account."); return; }
          } else await authService.login(values.email, values.password);
          await enter(mode === "register" ? "/onboarding" : "/dashboard");
        }))}>
          {mode === "register" && <Field label="Full name" error={errors.name?.message}><input autoComplete="name" {...register("name")} /></Field>}
          {emailNeeded && <Field label="Email address" error={errors.email?.message}><input type="email" autoComplete="email" {...register("email")} /></Field>}
          {passwordNeeded && <Field label="Password" error={errors.password?.message} noteId="password-note"><span className="password-field"><input type={showPassword ? "text" : "password"} autoComplete={mode === "login" ? "current-password" : "new-password"}
            aria-describedby={errors.password ? "password-note" : mode === "register" ? "password-rules" : undefined} aria-invalid={errors.password ? true : undefined} {...register("password")} />
            <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></span></Field>}
          {mode === "register" && !errors.password && <small id="password-rules" className="field-help">At least 10 characters, with uppercase and lowercase letters and a number.</small>}
          {error && <InlineMessage type="error">{error}</InlineMessage>}
          {message && <InlineMessage>{message}</InlineMessage>}
          {mode === "login" && <Link href="/forgot-password" className="text-link auth-forgot">Forgot password?</Link>}
          <Button type="submit" disabled={working}>{authButton[mode]} <ArrowRight size={16} /></Button>
        </form>
        {(mode === "login" || mode === "register") && (googleSignIn || isMock) && <div className="auth-alternatives">
          {googleSignIn && <Button variant="secondary" disabled={working} onClick={() => void submit(async () => { await authService.google(); await enter("/dashboard"); })}><GoogleMark /> Continue with Google</Button>}
          {isMock && <Button variant="ghost" disabled={working} onClick={() => void submit(async () => { authService.demo(); await refresh(); router.replace("/dashboard"); })}>Open demo workspace</Button>}
        </div>}
        <p className="auth-switch">{mode === "login" ? <>New to ParkFee? <Link href="/register">Create an owner account</Link></> : <Link href="/login">Back to sign in</Link>}</p>
      </div>
    </div>
    <aside className="auth-photo"><div><h2>Make space for more.</h2><p>Manage your parking spaces with ParkFee.</p></div></aside>
  </main>;
}

export function OwnerProfile({ owner, onboarding = false, run, busy }: { owner: Owner; onboarding?: boolean; run: Run; busy: boolean }) {
  const router = useRouter();
  const { register, getValues, formState: { errors }, handleSubmit } = useForm({
    defaultValues: { name: owner.name, phone: owner.phone, bio: owner.bio, property: owner.property, permission: owner.permission },
  });
  return <>
    <PageTitle title={onboarding ? "Set up your owner profile" : "Profile"} subtitle={onboarding ? "Tell us about yourself and the property you manage." : undefined}>
      {!onboarding && <ButtonLink href="/settings" variant="secondary"><Settings2 size={17} /> Settings</ButtonLink>}
    </PageTitle>
    <div className="detail-grid">
      <form className="card form-card" onSubmit={handleSubmit(async values => {
        if (await run(() => ownerService.update(values, onboarding), onboarding ? "Profile submitted for verification." : "Profile saved.") && onboarding) router.replace("/dashboard");
      })}>
        <SectionTitle title="Personal and property information" />
        <div className="form-grid"><Field label="Full name" error={errors.name?.message}><input autoComplete="name" {...register("name", { required: "Enter your name." })} /></Field>
          <Field label="Email address"><input type="email" value={owner.email} readOnly /></Field>
          <Field label="Phone number"><input type="tel" autoComplete="tel" placeholder="+91" {...register("phone")} /></Field>
          <Field label="Property address"><input autoComplete="street-address" {...register("property")} /></Field></div>
        <Field label="About you (optional)"><textarea rows={3} {...register("bio")} /></Field>
        <label className="check-line"><input type="checkbox" {...register("permission")} /> I own this property or have permission to offer parking here.</label>
        <div className="button-row"><Button type="submit" disabled={busy}>{onboarding ? "Submit and continue" : "Save changes"}</Button>
          {onboarding && <Button variant="secondary" disabled={busy} onClick={async () => {
            if (await run(() => ownerService.update(getValues()), "Onboarding progress saved.")) router.push("/dashboard");
          }}>Save and finish later</Button>}</div>
      </form>
      <aside className="card detail-card action-card"><SectionTitle title="Verification" />
        <div><VerificationBadge value={owner.verification} /></div>
        <p className="body-copy">{owner.verification === "approved" ? isMock ? "This is a sample approved owner profile." : "ParkFee has approved your owner profile." :
          owner.verification === "pending" ? "Your owner information is awaiting review." : "Submit your owner information for review."}</p>
        {!onboarding && !owner.onboarded && <ButtonLink href="/onboarding" variant="secondary">Continue onboarding <ArrowRight size={16} /></ButtonLink>}
        {!onboarding && <Link className="text-link" href="/payouts"><CreditCard size={16} /> Payout account <ChevronRight size={15} /></Link>}
      </aside>
    </div>
  </>;
}

export function Settings({ owner, run, busy, logout, previewTheme }: { owner: Owner; run: Run; busy: boolean; logout: () => void; previewTheme: (theme: Preferences["theme"]) => void }) {
  const [value, setValue] = useState(owner.preferences);
  const [support, setSupport] = useState("");
  function update(change: Partial<Preferences>) { setValue(previous => ({ ...previous, ...change })); }
  return <>
    <PageTitle title="Settings" />
    <div className="detail-grid">
      <form className="card form-card" onSubmit={event => {
        event.preventDefault();
        void run(async () => {
          if (value.push !== owner.preferences.push) {
            if (value.push) await notificationService.enablePush();
            else await notificationService.disablePush();
          }
          await ownerService.settings(value);
        }, "Settings saved.");
      }}>
        <SectionTitle title="Preferences" />
        <div className="form-grid">
          <Field label="Appearance"><select value={value.theme} onChange={event => {
            const theme = event.target.value as Preferences["theme"]; update({ theme }); previewTheme(theme);
          }}><option value="light">Light</option><option value="dark">Dark</option><option value="system">System</option></select></Field>
          <Field label="Default hourly price (₹)"><input required type="number" step="1" min="5" max="1000" inputMode="numeric" value={value.hourlyPaise / 100} onChange={event => update({ hourlyPaise: Math.round(Number(event.target.value) * 100) })} /></Field>
        </div>
        <div className="switch-list">
          <SwitchLine title="Approve requests automatically" note="New listings accept eligible requests without waiting for you." checked={value.autoApprove} change={autoApprove => update({ autoApprove })} />
          <SwitchLine title="Email notifications" note="Bookings, arrivals and payouts." checked={value.email} change={email => update({ email })} />
          <SwitchLine title="Push notifications" note={isMock ? "Not available in this demo." : "Alerts in this browser."} checked={value.push} disabled={isMock} change={push => update({ push })} />
        </div>
        <details className="settings-details"><summary><CalendarDays size={17} /> Default availability for new listings <ChevronDown size={16} className="summary-chevron" /></summary>
          <AvailabilityFields value={value.availability} onChange={availability => update({ availability })} compact /></details>
        <div><Button type="submit" disabled={busy}>Save settings</Button></div>
      </form>
      <aside className="card detail-card action-card"><SectionTitle title="Account and support" />
        <ButtonLink href="/profile" variant="secondary"><UserRound size={16} /> Profile and verification</ButtonLink>
        <ButtonLink href="/payouts" variant="secondary"><CreditCard size={16} /> Payout account</ButtonLink>
        <form className="issue-form" onSubmit={async event => {
          event.preventDefault();
          if (await run(() => ownerService.support(support), isMock ? "Support request saved in this demo." : "Support request sent.")) setSupport("");
        }}><Field label="Help and support"><textarea rows={3} minLength={8} maxLength={1000} required value={support} onChange={event => setSupport(event.target.value)} placeholder="How can we help?" /></Field>
          <Button variant="secondary" disabled={busy} type="submit"><CircleHelp size={16} /> Send support request</Button></form>
        <Button variant="ghost" onClick={logout} disabled={busy}><LogOut size={16} /> Log out</Button>
      </aside>
    </div>
  </>;
}

function SwitchLine({ title, note, checked, disabled, change }: { title: string; note: string; checked: boolean; disabled?: boolean; change: (checked: boolean) => void }) {
  return <div className="form-switch-line"><div><strong>{title}</strong><small>{note}</small></div><Toggle title={title} checked={checked} disabled={disabled} change={change} /></div>;
}

export function Notifications({ data, run, busy }: { data: Workspace; run: Run; busy: boolean }) {
  const unread = data.notifications.filter(item => !item.read).length;
  return <>
    <PageTitle title="Notifications" subtitle={unread ? "You have " + unread + " unread " + (unread === 1 ? "notification." : "notifications.") : "You’re all caught up."}>
      <Button variant="secondary" disabled={busy || !unread} onClick={() => void run(() => notificationService.markRead(), "All notifications marked as read.")}>Mark all as read</Button>
    </PageTitle>
    <section className="card notifications-card">
      {data.notifications.length ? data.notifications.slice().sort((a, b) => b.at.localeCompare(a.at)).map(item => <article className={"notice-row " + (item.read ? "" : "unread")} key={item.id}>
        <span className="notice-icon">{!item.read && <><i aria-hidden="true" /><span className="sr-only">Unread. </span></>}{["payment", "payout"].includes(item.kind) ? <CreditCard size={18} /> : item.kind === "verification" ? <ShieldCheck size={18} />
          : item.kind === "review" ? <Star size={18} /> : item.kind === "message" ? <MessageSquare size={18} /> : <Bell size={18} />}</span>
        <div>{item.href ? <Link href={item.href} onClick={() => { if (!item.read) void run(() => notificationService.markRead(item.id)); }}>{item.title}</Link> : <strong>{item.title}</strong>}
          <p>{item.description}</p><small>{localDate(item.at) === localDate() ? "Today" : formatDate(item.at)} · {formatTime(item.at)}</small></div>
        {!item.read && <Button variant="ghost" disabled={busy} onClick={() => void run(() => notificationService.markRead(item.id))}>Mark read</Button>}
      </article>) : <EmptyState title="No notifications yet" icon={<Bell size={20} />}>Booking, listing and payout updates will appear here.</EmptyState>}
    </section>
  </>;
}
