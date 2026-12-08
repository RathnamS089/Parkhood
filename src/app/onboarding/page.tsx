import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Logo } from "@/components/layout/logo";
import { requireSession } from "@/lib/auth";
import { OnboardingForm } from "./onboarding-form";

export const metadata: Metadata = { title: "Set up your account" };

export default async function OnboardingPage() {
  const s = await requireSession("/onboarding");
  if (s.profile.terms_accepted_at && s.profile.driver_onboarded_at) redirect("/explore");
  return (
    <div className="min-h-dvh">
      <header className="mx-auto max-w-xl px-5 pt-6"><Logo /></header>
      <main id="main" className="mx-auto max-w-xl px-5 py-8">
        <h1 className="font-display text-5xl font-black leading-[0.9]">Welcome to ParkFee</h1>
        <p className="mt-1 mb-8 text-sm text-muted-foreground">A few details so hosts know who is arriving and spaces can be matched to your vehicle.</p>
        <OnboardingForm defaultName={s.profile.full_name ?? ""} defaultPhone={s.profile.phone?.replace("+91", "") ?? ""} />
      </main>
    </div>
  );
}
