"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { getBrowserClient } from "@/lib/supabase/client";
import { phoneSchema } from "@/lib/validation";

/** Mobile OTP via Supabase Auth's SMS provider (only shown when configured). */
export function PhoneOtpForm({ next }: { next: string }) {
  const router = useRouter();
  const [phone, setPhone] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sendCode(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const parsed = phoneSchema.safeParse(new FormData(e.currentTarget).get("phone"));
    if (!parsed.success) return setError(parsed.error.issues[0].message);
    setLoading(true);
    const { error } = await getBrowserClient().auth.signInWithOtp({ phone: parsed.data });
    setLoading(false);
    if (error) return setError(error.message);
    setPhone(parsed.data);
    toast.success("Code sent by SMS");
  }

  async function verify(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const token = String(new FormData(e.currentTarget).get("otp")).trim();
    setLoading(true);
    const { error } = await getBrowserClient().auth.verifyOtp({ phone: phone!, token, type: "sms" });
    setLoading(false);
    if (error) return setError("That code is wrong or has expired.");
    router.replace(next);
    router.refresh();
  }

  if (!phone) {
    return (
      <form onSubmit={sendCode} className="space-y-4" noValidate>
        <Field label="Mobile number" htmlFor="phone" error={error ?? undefined}>
          <Input id="phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="98765 43210" required />
        </Field>
        <Button type="submit" className="w-full" loading={loading}>Send code</Button>
      </form>
    );
  }
  return (
    <form onSubmit={verify} className="space-y-4" noValidate>
      <Field label={`Code sent to ${phone}`} htmlFor="otp" error={error ?? undefined}>
        <Input id="otp" name="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required />
      </Field>
      <Button type="submit" className="w-full" loading={loading}>Verify and sign in</Button>
      <Button type="button" variant="link" onClick={() => setPhone(null)}>Use a different number</Button>
    </form>
  );
}
