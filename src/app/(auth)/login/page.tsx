import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/login-form";
import { getSession, safeNext } from "@/lib/auth";
import { features } from "@/lib/env";
import { Notice } from "@/components/ui/misc";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === "string" ? sp.next : null);
  if (await getSession()) redirect(next);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-5xl font-black leading-[0.9]">Sign in</h1>
        <p className="mt-1 text-sm text-muted-foreground">Find parking or manage your space.</p>
      </div>
      {sp.error === "auth" && <Notice tone="danger" title="That sign-in link is invalid or has expired." />}
      {sp.verified === "1" && <Notice title="Email verified. You can sign in now." />}
      <LoginForm next={next} googleEnabled={features.googleAuth} phoneEnabled={features.phoneAuth} />
    </div>
  );
}
