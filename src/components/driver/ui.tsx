"use client";
/**
 * Driver app UI kit, in the shadcn/ui style (Radix primitives + CVA + Tailwind
 * tokens). Uses the .pf-app theme variables, so it adapts to light and dark.
 */
import * as React from "react";
import { Dialog as RDialog, Slot, Tabs as RTabs } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, FlaskConical, Loader2, RefreshCw, Star, X } from "lucide-react";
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

/* Form controls ------------------------------------------------------------- */
export const inputClass =
  "h-12 w-full rounded-xl border border-input bg-card px-3.5 text-[15px] text-foreground placeholder:text-muted-foreground/80 transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25 disabled:opacity-60 aria-[invalid=true]:border-destructive";
export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...p }, ref) {
  return <input ref={ref} className={cn(inputClass, className)} {...p} />;
});
export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...p }, ref) {
  return <textarea ref={ref} className={cn(inputClass, "h-auto min-h-24 py-3", className)} {...p} />;
});
export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, ...p }, ref) {
  return <select ref={ref} className={cn(inputClass, "appearance-none bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2216%22 height=%2216%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%23888%22 stroke-width=%222%22><path d=%22m6 9 6 6 6-6%22/></svg>')] bg-[right_12px_center] bg-no-repeat pr-9", className)} {...p} />;
});
export function Field({ label, htmlFor, error, hint, children, className }: { label: string; htmlFor?: string; error?: string; hint?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="text-sm font-medium">{label}</label>
      {children}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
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
