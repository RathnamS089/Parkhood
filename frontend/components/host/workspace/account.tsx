"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { ArrowRight, BadgeCheck, Bell, CalendarDays, ChevronDown, ChevronRight, CircleHelp, CreditCard, IndianRupee, LogOut, MessageSquare, Settings2, ShieldCheck, Star, Timer, UserRound } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { COMMISSION_BPS, formatDate, formatTime, localDate, type Owner, type Preferences, type Workspace } from "@shared/owner/domain";
import { hostAccount, isMock, notificationService, ownerService } from "@/host/services";
import type { Run } from "./dashboard";
import { AvailabilityFields } from "./parking";
import { Button, ButtonLink, EmptyState, Field, InlineMessage, PageTitle, SectionTitle, Toggle, VerificationBadge } from "./ui";

const POINTS = [
  { Icon: IndianRupee, title: "Earn from an empty space", body: `You set hourly, daily or monthly prices. ParkFee keeps ${COMMISSION_BPS / 100}% of the parking fee, and you see the split on every booking.` },
  { Icon: Timer, title: "Only when you're away", body: "Make it bookable on weekdays 9 to 6 while you're at work, and it's yours again in the evening." },
  { Icon: ShieldCheck, title: "Your address stays private", body: "Drivers see an approximate area until they've paid. Entry instructions are shared only for confirmed bookings." },
  { Icon: BadgeCheck, title: "Checked before going live", body: "ParkFee reviews every space and your permission to rent it before it appears in search." },
];

/** A signed-in account that doesn't host yet: what hosting means, and the one step that turns it on. */
export function StartHosting({ started }: { started: () => Promise<void> }) {
  const [agree, setAgree] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  return <>
    <PageTitle title="Rent out your parking space" subtitle="Turn an unused driveway or stilt parking into steady income. Same account, same login: switch back to driving any time." />
    <div className="mb-4 grid gap-3 sm:grid-cols-2">
      {POINTS.map(({ Icon, title, body }) => <div key={title} className="card detail-card">
        <span className="icon-tile"><Icon size={20} /></span>
        <div><strong>{title}</strong><p className="body-copy">{body}</p></div>
      </div>)}
    </div>
    <section className="card form-card narrow-card">
      <label className="check-line"><input type="checkbox" checked={agree} onChange={event => setAgree(event.target.checked)} />
        <span>I have read the <Link className="text-link" href="/legal/host-agreement" target="_blank">Host Agreement</Link>. I will only list parking I own or have written permission to rent, never public roads, footpaths or shared common areas without approval.</span></label>
      {error && <InlineMessage type="error">{error}</InlineMessage>}
      <div><Button disabled={!agree || working} onClick={async () => {
        setError(""); setWorking(true);
        try { await hostAccount.start(); await started(); }
        catch (issue) { setError((issue as Error).message || "Hosting couldn't be turned on. Try again."); }
        finally { setWorking(false); }
      }}>Start hosting <ArrowRight size={16} /></Button></div>
    </section>
  </>;
}

export function OwnerProfile({ owner, onboarding = false, run, busy }: { owner: Owner; onboarding?: boolean; run: Run; busy: boolean }) {
  const router = useRouter();
  const { register, getValues, formState: { errors }, handleSubmit } = useForm({
    defaultValues: { name: owner.name, phone: owner.phone, bio: owner.bio, property: owner.property, permission: owner.permission },
  });
  return <>
    <PageTitle title={onboarding ? "Set up your host profile" : "Host profile"} subtitle={onboarding ? "Tell us about yourself and the property you manage." : undefined}>
      {!onboarding && <ButtonLink href="/host/settings" variant="secondary"><Settings2 size={17} /> Settings</ButtonLink>}
    </PageTitle>
    <div className="detail-grid">
      <form className="card form-card" onSubmit={handleSubmit(async values => {
        if (await run(() => ownerService.update(values, onboarding), onboarding ? "Profile submitted for verification." : "Profile saved.") && onboarding) router.replace("/host");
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
            if (await run(() => ownerService.update(getValues()), "Onboarding progress saved.")) router.push("/host");
          }}>Save and finish later</Button>}</div>
      </form>
      <aside className="card detail-card action-card"><SectionTitle title="Verification" />
        <div><VerificationBadge value={owner.verification} /></div>
        <p className="body-copy">{owner.verification === "approved" ? isMock ? "This is a sample approved host profile." : "ParkFee has approved your host profile." :
          owner.verification === "pending" ? "Your host details are awaiting review." : "Submit your host details for review."}</p>
        {!onboarding && !owner.onboarded && <ButtonLink href="/host/onboarding" variant="secondary">Continue onboarding <ArrowRight size={16} /></ButtonLink>}
        {!onboarding && <Link className="text-link" href="/host/payouts"><CreditCard size={16} /> Payout account <ChevronRight size={15} /></Link>}
      </aside>
    </div>
  </>;
}

/** Host settings. Appearance is the app's one theme setting (it changes the driver side too). */
export function Settings({ owner, run, busy, logout }: { owner: Owner; run: Run; busy: boolean; logout: () => void }) {
  const { theme, setTheme } = useTheme();
  const [value, setValue] = useState<Preferences>(() => ({ ...owner.preferences, theme: (theme as Preferences["theme"] | undefined) ?? owner.preferences.theme }));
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
            const next = event.target.value as Preferences["theme"]; update({ theme: next }); setTheme(next);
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
        <ButtonLink href="/host/profile" variant="secondary"><UserRound size={16} /> Host profile and verification</ButtonLink>
        <ButtonLink href="/host/payouts" variant="secondary"><CreditCard size={16} /> Payout account</ButtonLink>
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
