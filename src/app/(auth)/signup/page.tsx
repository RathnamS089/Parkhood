import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignupForm } from "@/components/auth/signup-form";
import { getSession, safeNext } from "@/lib/auth";
import { features } from "@/lib/env";

export const metadata: Metadata = { title: "Create account" };

export default async function SignupPage({ searchParams }: PageProps<"/signup">) {
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === "string" ? sp.next : null);
  if (await getSession()) redirect(next);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-5xl font-black leading-[0.9]">Create your ParkFee account</h1>
        <p className="mt-1 text-sm text-muted-foreground">One account to park and to host. You can switch modes any time.</p>
      </div>
      <SignupForm next={next} googleEnabled={features.googleAuth} />
    </div>
  );
}
