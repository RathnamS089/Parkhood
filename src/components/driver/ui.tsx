"use client";
/**
 * Driver app UI kit, in the shadcn/ui style (Radix primitives + CVA + Tailwind
 * tokens). Uses the .pf-app theme variables, so it adapts to light and dark.
 */
import * as React from "react";
import { Dialog as RDialog, Slot, Tabs as RTabs } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, Check, CircleAlert, FlaskConical, Loader2, RefreshCw, Star, X } from "lucide-react";
import { cn } from "@/lib/utils";

/* Button ------------------------------------------------------------------ */
export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold transition-[background-color,color,box-shadow,transform] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 cursor-pointer",
  {
    variants: {
      variant: {
        primary: "bg-primary text-primary-foreground hover:bg-[var(--primary-hover)]",
        secondary: "bg-muted text-foreground hover:bg-[color-mix(in_oklab,var(--muted),var(--foreground)_6%)]",
        outline: "border border-input bg-card text-foreground hover:bg-muted",
        ghost: "text-foreground hover:bg-muted",
        danger: "bg-destructive text-destructive-foreground hover:opacity-90",
        link: "text-accent-text underline-offset-4 hover:underline px-0 h-auto",
      },
      size: { sm: "h-9 px-3", md: "h-11 px-4", lg: "h-12 px-5 text-base", icon: "size-10 rounded-full" },
      block: { true: "w-full" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);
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
  return <div className={cn("rounded-2xl border border-border bg-card text-card-foreground shadow-card", className)} {...p} />;
}
export function Section({ title, action, children, className }: { title: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("space-y-3", className)}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold tracking-tight">{title}</h2>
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
  neutral: "bg-muted text-foreground/80",
  success: "bg-accent-soft text-accent-text",
  warning: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  danger: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
  info: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
} as const;
export type Tone = keyof typeof tones;
export function Badge({ tone = "neutral", className, ...p }: React.HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium [&_svg]:size-3", tones[tone], className)} {...p} />;
}

/** Marks anything simulated: mock data, mock payments, dev maps. */
export function MockBadge({ children = "Mock", className }: { children?: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full border border-dashed border-amber-500/60 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-800 dark:bg-amber-950/50 dark:text-amber-200", className)}>
      <FlaskConical className="size-3" aria-hidden />{children}
    </span>
  );
}

export function Chip({ active, className, children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors [&_svg]:size-4",
        active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-muted",
        className,
      )}
      {...p}
    >
      {children}
    </button>
  );
}

/* Form controls -------------------------------------------------------------
   Filled fields in the Apple style: a soft fill at rest, a white field with an
   accent ring while typing, a red ring and a sentence that says how to fix it on
   error. 16px text so phones don't zoom, 48px tall so they're easy to hit. */
export const inputClass =
  "h-12 w-full rounded-xl border-0 bg-[var(--field)] px-4 text-base text-foreground shadow-[inset_0_0_0_1px_var(--field-line)] outline-none placeholder:text-[var(--placeholder)] transition-[background-color,box-shadow] duration-150 hover:shadow-[inset_0_0_0_1px_var(--input)] focus:bg-card focus:shadow-[inset_0_0_0_1.5px_var(--primary),0_0_0_4px_color-mix(in_oklab,var(--primary)_16%,transparent)] focus-visible:outline-none disabled:opacity-60 aria-[invalid=true]:shadow-[inset_0_0_0_1.5px_var(--destructive)] aria-[invalid=true]:focus:shadow-[inset_0_0_0_1.5px_var(--destructive),0_0_0_4px_color-mix(in_oklab,var(--destructive)_14%,transparent)]";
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
      <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 flex items-center border-r border-[var(--field-line)] pl-4 pr-3 text-base text-muted-foreground">{prefix}</span>
      <input ref={ref} className={cn(inputClass, "pl-[4.25rem]", className)} {...p} />
    </div>
  );
});
export function Field({ label, htmlFor, error, hint, optional, valid, children, className }: {
  label: string; htmlFor?: string; error?: string; hint?: React.ReactNode; optional?: boolean; valid?: boolean; children: React.ReactNode; className?: string;
}) {
  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={htmlFor} className="text-sm font-medium text-foreground">{label}</label>
        {valid ? <span className="inline-flex items-center gap-1 text-xs font-medium text-accent-text"><Check className="size-3.5" aria-hidden />Looks good</span>
          : optional ? <span className="text-xs text-muted-foreground">Optional</span> : null}
      </div>
      {children}
      {error ? <p role="alert" className="flex items-start gap-1.5 text-sm text-destructive"><CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{error}</p>
        : hint ? <p className="text-[13px] leading-snug text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** A checkbox drawn as a rounded square with a tick; the native input keeps keyboard and form behaviour. */
export const Checkbox = React.forwardRef<HTMLInputElement, Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">>(function Checkbox({ className, ...p }, ref) {
  return (
    <span className={cn("relative inline-grid size-5 shrink-0 place-items-center", className)}>
      <input ref={ref} type="checkbox" className="peer size-5 cursor-pointer appearance-none rounded-[6px] bg-card shadow-[inset_0_0_0_1.5px_var(--input)] transition-colors checked:bg-primary checked:shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] aria-[invalid=true]:shadow-[inset_0_0_0_1.5px_var(--destructive)]" {...p} />
      <Check aria-hidden strokeWidth={3} className="pointer-events-none absolute size-3.5 text-primary-foreground opacity-0 transition-opacity peer-checked:opacity-100" />
    </span>
  );
});
/** A sentence you agree to, with its checkbox. The whole row is the hit area. */
export function CheckRow({ children, error, className, ...p }: Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> & { error?: string; children: React.ReactNode }) {
  return (
    <div className={className}>
      <label className={cn("flex cursor-pointer items-start gap-3 rounded-xl p-3 text-sm leading-relaxed transition-colors hover:bg-[var(--field)]", error ? "bg-destructive/5" : "")}>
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
    <div role="radiogroup" aria-label={label} className={cn("grid auto-cols-fr grid-flow-col gap-1 rounded-xl bg-[var(--field)] p-1 shadow-[inset_0_0_0_1px_var(--field-line)]", className)}>
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button key={o.value} ref={(el) => { refs.current[i] = el; }} type="button" role="radio" aria-checked={on} tabIndex={on || (idx < 0 && i === 0) ? 0 : -1}
            onClick={() => onChange(o.value)} onKeyDown={(e) => onKey(e, i)}
            className={cn("relative whitespace-nowrap rounded-[9px] px-3 font-medium transition-colors", size === "sm" ? "h-8 text-[13px]" : "h-10 text-sm", on ? "text-foreground" : "text-muted-foreground hover:text-foreground")}>
            {on && <motion.span layoutId={`seg-${id}`} className="absolute inset-0 rounded-[9px] bg-card shadow-[0_1px_2px_rgb(0_0_0/0.08),0_2px_8px_rgb(0_0_0/0.06)] dark:bg-white/15" transition={{ type: "spring", damping: 32, stiffness: 420 }} />}
            <span className="relative">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** A form section: a title and a short line about why we ask, then its fields. */
export function FormSection({ title, description, icon, action, children, className, id, ...rest }: Omit<React.HTMLAttributes<HTMLElement>, "title"> & { title: React.ReactNode; description?: React.ReactNode; icon?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string; id?: string }) {
  const auto = React.useId();
  const hid = id ?? auto;
  return (
    <section aria-labelledby={hid} className={cn("rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6", className)} {...rest}>
      <div className="mb-5 flex items-start gap-3">
        {icon && <span aria-hidden className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-text [&_svg]:size-[18px]">{icon}</span>}
        <div className="min-w-0 flex-1">
          <h2 id={hid} className="text-[17px] font-semibold leading-tight">{title}</h2>
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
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
        <span className="block text-sm font-medium">{label}</span>
        {description && <span className="block text-xs text-muted-foreground">{description}</span>}
      </span>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn("relative h-7 w-12 shrink-0 rounded-full transition-colors", checked ? "bg-primary" : "bg-input")}
      >
        <span className={cn("absolute top-0.5 left-0.5 size-6 rounded-full bg-white shadow transition-transform", checked && "translate-x-5")} />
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
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-border px-6 py-12 text-center">
      {icon && <div className="mb-3 flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground [&_svg]:size-6">{icon}</div>}
      <h3 className="text-base font-semibold">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center rounded-2xl border border-destructive/30 bg-destructive/5 px-6 py-10 text-center">
      <AlertTriangle className="mb-2 size-6 text-destructive" aria-hidden />
      <p className="text-sm font-medium">{message}</p>
      {onRetry && <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}><RefreshCw />Try again</Button>}
    </div>
  );
}
export function Notice({ tone = "info", title, children, className }: { tone?: "info" | "warning" | "mock"; title: string; children?: React.ReactNode; className?: string }) {
  const t = { info: "border-border bg-muted/60", warning: "border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40", mock: "border-dashed border-amber-400/70 bg-amber-50/70 dark:bg-amber-950/30" }[tone];
  return (
    <div className={cn("rounded-xl border p-3.5 text-sm", t, className)}>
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
              <motion.div className="fixed inset-0 z-[80] bg-black/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
            </RDialog.Overlay>
            <RDialog.Content asChild forceMount aria-describedby={description ? undefined : undefined}>
              <motion.div
                className="pf-app fixed inset-x-0 bottom-0 z-[90] flex max-h-[90dvh] flex-col rounded-t-3xl border border-border bg-card text-card-foreground shadow-2xl sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-full sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl"
                initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }} transition={{ type: "spring", damping: 30, stiffness: 320 }}
              >
                <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-input sm:hidden" aria-hidden />
                <div className="flex items-start justify-between gap-4 px-5 pt-4">
                  <div>
                    <RDialog.Title className="text-lg font-semibold">{title}</RDialog.Title>
                    {description ? <RDialog.Description className="mt-0.5 text-sm text-muted-foreground">{description}</RDialog.Description> : <RDialog.Description className="sr-only">{title}</RDialog.Description>}
                  </div>
                  <RDialog.Close className="rounded-full p-2 hover:bg-muted" aria-label="Close"><X className="size-5" /></RDialog.Close>
                </div>
                <div className="overflow-y-auto px-5 py-4">{children}</div>
                {footer && <div className="border-t border-border px-5 py-4 pb-safe">{footer}</div>}
              </motion.div>
            </RDialog.Content>
          </RDialog.Portal>
        )}
      </AnimatePresence>
    </RDialog.Root>
  );
}

/* Tabs ---------------------------------------------------------------------- */
export function Tabs<T extends string>({ value, onValueChange, items, className }: { value: T; onValueChange: (v: T) => void; items: { value: T; label: string; count?: number }[]; className?: string }) {
  return (
    <RTabs.Root value={value} onValueChange={(v) => onValueChange(v as T)} className={className}>
      <RTabs.List className="no-scrollbar flex gap-1 overflow-x-auto rounded-xl bg-muted p-1" aria-label="Booking tabs">
        {items.map((it) => (
          <RTabs.Trigger key={it.value} value={it.value} className="relative flex-1 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors data-[state=active]:text-foreground">
            {value === it.value && <motion.span layoutId="pf-tab" className="absolute inset-0 rounded-lg bg-card shadow-card" transition={{ type: "spring", damping: 30, stiffness: 400 }} />}
            <span className="relative">{it.label}{it.count ? <span className="ml-1.5 rounded-full bg-primary/15 px-1.5 text-xs text-accent-text">{it.count}</span> : null}</span>
          </RTabs.Trigger>
        ))}
      </RTabs.List>
    </RTabs.Root>
  );
}

/* Sticky action bar ---------------------------------------------------------- */
export function StickyBar({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 pb-safe backdrop-blur", className)}>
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
