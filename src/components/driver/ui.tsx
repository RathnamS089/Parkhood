"use client";
/**
 * Driver app UI kit, in the shadcn/ui style (Radix primitives + CVA + Tailwind
 * tokens). Uses the .pf-app theme variables, so it adapts to light and dark.
 */
import * as React from "react";
import { Dialog as RDialog, Slot, Tabs as RTabs } from "radix-ui";
import type { VariantProps } from "class-variance-authority";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, Check, CircleAlert, Loader2, RefreshCw, Star, X } from "lucide-react";
import { cn } from "@/lib/utils";

/* Button ------------------------------------------------------------------ */
export { buttonVariants } from "./button-variants";
import { buttonVariants } from "./button-variants";
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
}
export function Button({ className, variant, size, block, asChild, loading, children, disabled, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp className={cn(buttonVariants({ variant, size, block }), className)} disabled={disabled || loading} aria-busy={loading || undefined} {...props}>
      {asChild ? children : (<>{loading && <Loader2 className="animate-spin" aria-hidden />}{children}</>)}
    </Comp>
  );
}

/* Surfaces ----------------------------------------------------------------- */
export function Card({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-2xl border border-border bg-card text-card-foreground", className)} {...p} />;
}
export function Section({ title, action, children, className }: { title: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("space-y-3", className)}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[20px] font-semibold tracking-[-0.015em]">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
export function Divider({ className }: { className?: string }) {
  return <hr className={cn("border-border", className)} />;
}

/* Badges & chips ------------------------------------------------------------ */
const tones = {
  neutral: "bg-field text-muted-foreground",
  success: "bg-accent-soft text-accent-text",
  warning: "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200",
  danger: "bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300",
  info: "bg-field text-foreground",
} as const;
export type Tone = keyof typeof tones;
export function Badge({ tone = "neutral", className, ...p }: React.HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium [&_svg]:size-3.5", tones[tone], className)} {...p} />;
}

/** Marks anything simulated: mock data, mock payments, dev maps. Quiet, but always there. */
export function MockBadge({ children = "Demo", className }: { children?: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full bg-field/95 px-2 py-0.5 text-[11px] font-medium text-muted-foreground", className)}>
      <span aria-hidden className="size-1.5 rounded-full bg-amber-500" />{children}
    </span>
  );
}

export function Chip({ active, className, children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-medium transition-[background-color,color,transform] duration-200 ease-[var(--ease-out)] active:scale-[0.97] [&_svg]:size-4",
        active ? "bg-primary text-primary-foreground" : "bg-field text-foreground hover:bg-[color-mix(in_oklab,var(--field),var(--foreground)_6%)]",
        className,
      )}
      {...p}
    >
      {children}
    </button>
  );
}

/* Form controls -------------------------------------------------------------
   Filled fields: a grey fill at rest, a clean field with a 2px line while
   typing, a red line and a sentence that says how to fix it on error.
   17px text (Apple body), 48px tall. */
export const inputClass =
  "h-12 w-full rounded-xl border-0 bg-field px-4 text-[17px] text-foreground outline-none placeholder:text-[var(--placeholder)] transition-[background-color,box-shadow] duration-200 ease-[var(--ease-out)] hover:bg-[color-mix(in_oklab,var(--field),var(--foreground)_4%)] focus:bg-card focus:shadow-[inset_0_0_0_2px_var(--foreground)] focus-visible:outline-none disabled:opacity-50 aria-[invalid=true]:shadow-[inset_0_0_0_2px_var(--destructive)]";
export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...p }, ref) {
  return <input ref={ref} className={cn(inputClass, className)} {...p} />;
});
export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...p }, ref) {
  return <textarea ref={ref} className={cn(inputClass, "h-auto min-h-24 py-3", className)} {...p} />;
});
export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, ...p }, ref) {
  return <select ref={ref} className={cn(inputClass, "appearance-none bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2216%22 height=%2216%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%23777%22 stroke-width=%222%22><path d=%22m6 9 6 6 6-6%22/></svg>')] bg-[right_14px_center] bg-no-repeat pr-10", className)} {...p} />;
});
/** A text field with something fixed at the start, like "+91" before a phone number. */
export const AffixInput = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement> & { prefix: React.ReactNode }>(function AffixInput({ prefix, className, ...p }, ref) {
  return (
    <div className="relative">
      <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4 pr-3 text-[17px] text-muted-foreground">{prefix}</span>
      <input ref={ref} className={cn(inputClass, "pl-[4.25rem]", className)} {...p} />
    </div>
  );
});
export function Field({ label, htmlFor, error, hint, optional, valid, children, className }: {
  label: string; htmlFor?: string; error?: string; hint?: React.ReactNode; optional?: boolean; valid?: boolean; children: React.ReactNode; className?: string;
}) {
  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={htmlFor} className="text-[15px] font-medium text-foreground">{label}</label>
        {valid ? <Check className="size-4 text-accent-text" strokeWidth={2.5} aria-label="Done" />
          : optional ? <span className="text-[13px] text-muted-foreground">Optional</span> : null}
      </div>
      {children}
      <AnimatePresence initial={false} mode="wait">
        {error ? (
          <motion.p key="e" role="alert" initial={{ opacity: 0, y: -2 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} className="flex items-start gap-1.5 text-[13px] text-destructive"><CircleAlert className="mt-px size-4 shrink-0" aria-hidden />{error}</motion.p>
        ) : hint ? <p className="text-[13px] leading-snug text-muted-foreground">{hint}</p> : null}
      </AnimatePresence>
    </div>
  );
}

/** A checkbox drawn as a rounded square with a tick; the native input keeps keyboard and form behaviour. */
export const Checkbox = React.forwardRef<HTMLInputElement, Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">>(function Checkbox({ className, ...p }, ref) {
  return (
    <span className={cn("relative inline-grid size-5 shrink-0 place-items-center", className)}>
      <input ref={ref} type="checkbox" className="peer size-5 cursor-pointer appearance-none rounded-[6px] bg-card shadow-[inset_0_0_0_1.5px_var(--input)] transition-colors duration-150 checked:bg-primary checked:shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] aria-[invalid=true]:shadow-[inset_0_0_0_1.5px_var(--destructive)]" {...p} />
      <Check aria-hidden strokeWidth={3} className="pointer-events-none absolute size-3.5 text-primary-foreground opacity-0 transition-opacity peer-checked:opacity-100" />
    </span>
  );
});
/** A sentence you agree to, with its checkbox. The whole row is the hit area. */
export function CheckRow({ children, error, className, ...p }: Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> & { error?: string; children: React.ReactNode }) {
  return (
    <div className={className}>
      <label className={cn("flex cursor-pointer items-start gap-3 rounded-xl p-3 text-[15px] leading-snug transition-colors hover:bg-field", error ? "bg-destructive/5" : "")}>
        <Checkbox aria-invalid={!!error || undefined} className="mt-0.5" {...p} />
        <span>{children}</span>
      </label>
      {error && <p role="alert" className="mt-1 flex items-start gap-1.5 px-3 text-sm text-destructive"><CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{error}</p>}
    </div>
  );
}

/**
 * Segmented control: one choice from two to five equal options, as on iOS and
 * macOS. A radio group underneath, so arrow keys move the choice.
 */
export function Segmented<T extends string>({ value, onChange, options, label, className, size = "md" }: {
  value: T | ""; onChange: (v: T) => void; options: { value: T; label: React.ReactNode }[]; label: string; className?: string; size?: "sm" | "md";
}) {
  const id = React.useId();
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const idx = options.findIndex((o) => o.value === value);
  function onKey(e: React.KeyboardEvent, i: number) {
    const d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = (i + d + options.length) % options.length;
    onChange(options[n].value);
    refs.current[n]?.focus();
  }
  return (
    <div role="radiogroup" aria-label={label} className={cn("grid auto-cols-fr grid-flow-col gap-0.5 rounded-[10px] bg-field p-0.5", className)}>
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button key={o.value} ref={(el) => { refs.current[i] = el; }} type="button" role="radio" aria-checked={on} tabIndex={on || (idx < 0 && i === 0) ? 0 : -1}
            onClick={() => onChange(o.value)} onKeyDown={(e) => onKey(e, i)}
            className={cn("relative whitespace-nowrap rounded-[8px] px-3 font-medium transition-colors", size === "sm" ? "h-8 text-[13px]" : "h-9 text-sm", on ? "text-foreground" : "text-muted-foreground hover:text-foreground")}>
            {on && <motion.span layoutId={`seg-${id}`} className="absolute inset-0 rounded-[8px] bg-card shadow-[0_0_0_0.5px_rgb(0_0_0/0.04),0_3px_8px_rgb(0_0_0/0.12)] dark:bg-[#636366]" transition={{ type: "spring", damping: 34, stiffness: 460 }} />}
            <span className="relative">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** A form section: a title (and, rarely, one short line), then its fields. Sections are divided by a hairline. */
export function FormSection({ title, description, icon, action, children, className, id, ...rest }: Omit<React.HTMLAttributes<HTMLElement>, "title"> & { title: React.ReactNode; description?: React.ReactNode; icon?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string; id?: string }) {
  const auto = React.useId();
  const hid = id ?? auto;
  void icon; // sections no longer draw an icon tile
  return (
    <section aria-labelledby={hid} className={cn("border-t border-border pt-8 first:border-t-0 first:pt-0", className)} {...rest}>
      <div className="mb-5 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 id={hid} className="text-[22px] font-semibold leading-tight tracking-[-0.015em]">{title}</h2>
          {description && <p className="mt-1 text-[15px] text-muted-foreground">{description}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {children}
    </section>
  );
}

export function Toggle({ checked, onChange, label, description, id }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string; id: string }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center justify-between gap-4 py-3">
      <span>
        <span className="block text-[15px] font-medium">{label}</span>
        {description && <span className="block text-[13px] text-muted-foreground">{description}</span>}
      </span>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn("relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors duration-200", checked ? "bg-[#34c759]" : "bg-[#e9e9eb] dark:bg-[#39393d]")}
      >
        <span className={cn("absolute left-0.5 top-0.5 size-[27px] rounded-full bg-white shadow-[0_3px_8px_rgb(0_0_0/0.15),0_3px_1px_rgb(0_0_0/0.06)] transition-transform duration-300 ease-[var(--ease-out)]", checked && "translate-x-5")} />
      </button>
    </label>
  );
}

export function StarInput({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} star${n > 1 ? "s" : ""}`} onClick={() => onChange(n)} className="rounded-md p-1 transition-transform active:scale-90">
          <Star className={cn("size-8", n <= value ? "fill-amber-400 text-amber-400" : "text-input")} />
        </button>
      ))}
    </div>
  );
}

export function Rating({ value, count, className }: { value: number | null; count?: number; className?: string }) {
  if (value == null) return <span className={cn("text-xs text-muted-foreground", className)}>New</span>;
  return (
    <span className={cn("inline-flex items-center gap-1 text-sm font-medium", className)}>
      <Star className="size-3.5 fill-amber-400 text-amber-400" aria-hidden />
      {value.toFixed(1)}
      {count != null && <span className="font-normal text-muted-foreground">({count})</span>}
    </span>
  );
}

/* States -------------------------------------------------------------------- */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("animate-pulse rounded-xl bg-muted", className)} />;
}
export function EmptyState({ icon, title, description, action }: { icon?: React.ReactNode; title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      {icon && <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-field text-muted-foreground [&_svg]:size-6">{icon}</div>}
      <h3 className="text-[17px] font-semibold">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-[15px] text-muted-foreground">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center rounded-2xl bg-field px-6 py-10 text-center">
      <AlertTriangle className="mb-2 size-6 text-destructive" aria-hidden />
      <p className="text-sm font-medium">{message}</p>
      {onRetry && <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}><RefreshCw />Try again</Button>}
    </div>
  );
}
export function Notice({ tone = "info", title, children, className }: { tone?: "info" | "warning" | "mock"; title: string; children?: React.ReactNode; className?: string }) {
  const t = { info: "bg-field", warning: "bg-amber-50 dark:bg-amber-950/40", mock: "bg-amber-50/80 dark:bg-amber-950/30" }[tone];
  return (
    <div className={cn("rounded-xl p-3.5 text-sm", t, className)}>
      <p className="font-medium">{title}</p>
      {children && <div className="mt-0.5 text-muted-foreground">{children}</div>}
    </div>
  );
}

/* Sheet (bottom on mobile, centred dialog on desktop) ----------------------- */
export function Sheet({ open, onOpenChange, title, description, children, footer }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; children: React.ReactNode; footer?: React.ReactNode;
}) {
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <RDialog.Portal forceMount>
            <RDialog.Overlay asChild forceMount>
              <motion.div className="fixed inset-0 z-[80] bg-black/35" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }} />
            </RDialog.Overlay>
            <RDialog.Content asChild forceMount aria-describedby={description ? undefined : undefined}>
              <motion.div
                className="pf-app fixed inset-x-0 bottom-0 z-[90] flex max-h-[90dvh] flex-col rounded-t-[28px] bg-card text-card-foreground shadow-[0_-10px_40px_rgb(0_0_0/0.18)] sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-full sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[24px] sm:shadow-[0_24px_80px_rgb(0_0_0/0.25)]"
                initial={{ y: 32, opacity: 0, scale: 0.98 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: 24, opacity: 0, scale: 0.98 }} transition={{ type: "spring", damping: 34, stiffness: 380 }}
              >
                <div className="mx-auto mt-2 h-[5px] w-9 rounded-full bg-input sm:hidden" aria-hidden />
                <div className="flex items-start justify-between gap-4 px-6 pt-5">
                  <div>
                    <RDialog.Title className="text-[20px] font-semibold tracking-[-0.015em]">{title}</RDialog.Title>
                    {description ? <RDialog.Description className="mt-1 text-[15px] text-muted-foreground">{description}</RDialog.Description> : <RDialog.Description className="sr-only">{title}</RDialog.Description>}
                  </div>
                  <RDialog.Close className="grid size-8 shrink-0 place-items-center rounded-full bg-field text-muted-foreground transition-colors hover:text-foreground" aria-label="Close"><X className="size-4" strokeWidth={2.5} /></RDialog.Close>
                </div>
                <div className="overflow-y-auto px-6 py-5">{children}</div>
                {footer && <div className="border-t border-border px-6 py-4 pb-safe">{footer}</div>}
              </motion.div>
            </RDialog.Content>
          </RDialog.Portal>
        )}
      </AnimatePresence>
    </RDialog.Root>
  );
}

/* Tabs ---------------------------------------------------------------------- */
export function Tabs<T extends string>({ value, onValueChange, items, className, label = "Booking tabs" }: { value: T; onValueChange: (v: T) => void; items: { value: T; label: string; count?: number }[]; className?: string; label?: string }) {
  return (
    <RTabs.Root value={value} onValueChange={(v) => onValueChange(v as T)} className={className}>
      <RTabs.List className="no-scrollbar flex gap-0.5 overflow-x-auto rounded-[10px] bg-field p-0.5" aria-label={label}>
        {items.map((it) => (
          <RTabs.Trigger key={it.value} value={it.value} className="relative flex-1 whitespace-nowrap rounded-[8px] px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors data-[state=active]:text-foreground">
            {value === it.value && <motion.span layoutId="pf-tab" className="absolute inset-0 rounded-[8px] bg-card shadow-[0_0_0_0.5px_rgb(0_0_0/0.04),0_3px_8px_rgb(0_0_0/0.12)] dark:bg-[#636366]" transition={{ type: "spring", damping: 34, stiffness: 460 }} />}
            <span className="relative">{it.label}{it.count ? <span className="ml-1.5 rounded-full bg-foreground/10 px-1.5 text-xs tabular-nums text-foreground">{it.count}</span> : null}</span>
          </RTabs.Trigger>
        ))}
      </RTabs.List>
    </RTabs.Root>
  );
}

/* Sticky action bar ---------------------------------------------------------- */
export function StickyBar({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 pb-safe backdrop-blur-xl", className)}>
      <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">{children}</div>
    </div>
  );
}

const noopSubscribe = () => () => {};
/** True after hydration. Screens that read the clock render only then, so the
 * server's time zone or clock never disagrees with the phone's. */
export function useHydrated() {
  return React.useSyncExternalStore(noopSubscribe, () => true, () => false);
}
export function ClientOnly({ children, fallback = null }: { children: React.ReactNode; fallback?: React.ReactNode }) {
  return useHydrated() ? <>{children}</> : <>{fallback}</>;
}

/**
 * A rupee amount that rolls to its new value when it changes (about a third
 * of a second), so a price update is noticed. Still under reduced motion.
 */
export function AnimatedINR({ paise, format, className }: { paise: number; format: (p: number) => string; className?: string }) {
  const [shown, setShown] = React.useState(paise);
  const from = React.useRef(paise);
  React.useEffect(() => {
    const start = from.current;
    if (start === paise) return;
    const ms = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 1 : 350;
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      const v = Math.round(start + (paise - start) * (1 - Math.pow(1 - k, 3)));
      from.current = v;
      setShown(k >= 1 ? paise : v);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [paise]);
  return <span className={cn("tabular-nums", className)}><span className="sr-only">{format(paise)}</span><span aria-hidden>{format(shown)}</span></span>;
}
