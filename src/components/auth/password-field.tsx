"use client";
import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Check, Copy, Eye, EyeOff, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { Input, Label } from "@/components/ui/input";
import { STRENGTH_LABELS, checkPassword, generatePassword, type PasswordContext } from "@/lib/password";
import { cn } from "@/lib/utils";

const BAR = ["bg-red-500", "bg-orange-500", "bg-amber-400", "bg-pop", "bg-pop"];

/**
 * New-password input with a live strength meter, rule checklist, show/hide
 * and a "suggest a strong password" generator. Use checkPassword() with the
 * same context on submit.
 */
export function PasswordField({
  id = "password", name = "password", label = "Password", error, context, onChange,
}: {
  id?: string; name?: string; label?: string; error?: string; context?: PasswordContext; onChange?: (v: string) => void;
}) {
  const [value, setValue] = useState("");
  const [show, setShow] = useState(false);
  const check = useMemo(() => checkPassword(value, context), [value, context]);
  const set = (v: string) => { setValue(v); onChange?.(v); };

  async function suggest() {
    const pw = generatePassword();
    set(pw);
    setShow(true);
    try {
      await navigator.clipboard.writeText(pw);
      toast.success("Strong password copied. Save it in your password manager.");
    } catch {
      toast.message("Save this password somewhere safe before continuing.");
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-end justify-between gap-2">
        <Label htmlFor={id}>{label}</Label>
        <button type="button" onClick={suggest} className="inline-flex items-center gap-1 text-xs font-semibold text-accent-text hover:underline">
          <Sparkles className="size-3.5" /> Suggest a strong password
        </button>
      </div>
      <div className="relative">
        <Input id={id} name={name} type={show ? "text" : "password"} autoComplete="new-password" required value={value}
          onChange={(e) => set(e.target.value)} aria-invalid={!!error} aria-describedby={`${id}-strength`} className="pr-20 font-mono" spellCheck={false} />
        <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 gap-0.5">
          {value && show && (
            <button type="button" aria-label="Copy password" onClick={() => navigator.clipboard?.writeText(value).then(() => toast.success("Copied"))} className="grid size-8 place-items-center rounded-full hover:bg-muted"><Copy className="size-4" /></button>
          )}
          <button type="button" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow((s) => !s)} className="grid size-8 place-items-center rounded-full hover:bg-muted">
            {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
      </div>
      <div id={`${id}-strength`} aria-live="polite" className="space-y-2">
        <div className="flex items-center gap-2">
          <div className="grid flex-1 grid-cols-4 gap-1" aria-hidden>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-1.5 overflow-hidden rounded-full bg-muted">
                <motion.div className={cn("h-full rounded-full", BAR[check.score])} initial={false}
                  animate={{ width: value && (i < check.score || (i === 0 && value)) ? "100%" : "0%" }} transition={{ duration: 0.25, delay: i * 0.04 }} />
              </div>
            ))}
          </div>
          <span className="w-20 text-right font-mono text-[11px] text-muted-foreground">{value ? STRENGTH_LABELS[check.score] : ""}</span>
        </div>
        {value && (
          <ul className="grid gap-1 text-xs sm:grid-cols-2">
            {check.rules.map((r) => (
              <li key={r.id} className={cn("flex items-start gap-1.5", r.met ? "text-accent-text" : "text-muted-foreground")}>
                {r.met ? <Check className="mt-px size-3.5 shrink-0" /> : <X className="mt-px size-3.5 shrink-0" />} {r.label}
              </li>
            ))}
          </ul>
        )}
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      </div>
    </div>
  );
}
