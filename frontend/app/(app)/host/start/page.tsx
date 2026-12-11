import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BadgeCheck, IndianRupee, ShieldCheck, Timer } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Card } from "@/components/ui/card";
import { requireOnboarded } from "@backend/lib/auth";
import { BecomeHostForm } from "./become-host-form";

export const metadata: Metadata = { title: "Become a host" };

const POINTS = [
  { Icon: IndianRupee, title: "Earn from an empty space", body: "You set hourly, daily or monthly prices. ParkFee keeps a 15% commission; you see the exact split before every booking." },
  { Icon: Timer, title: "Only when you're away", body: "Make it bookable on weekdays 9 to 6 while you're at work, and it's yours again in the evening." },
  { Icon: ShieldCheck, title: "Your address stays private", body: "Drivers see an approximate area until they've paid. Entry instructions are shared only for confirmed bookings." },
  { Icon: BadgeCheck, title: "Verified before going live", body: "Our team reviews every listing and your permission to rent it before it appears in search." },
];

export default async function BecomeHostPage() {
  const s = await requireOnboarded();
  if (s.roles.includes("host")) redirect("/host");
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Rent out your parking space" description="Turn your unused driveway or stilt parking into steady income." />
      <div className="mb-8 grid gap-3 sm:grid-cols-2">
        {POINTS.map(({ Icon, title, body }) => (
          <Card key={title} className="pf-lift p-4">
            <Icon className="mb-2 size-5 text-accent-text" aria-hidden />
            <p className="font-medium">{title}</p>
            <p className="mt-1 text-sm text-muted-foreground">{body}</p>
          </Card>
        ))}
      </div>
      <BecomeHostForm />
    </div>
  );
}
