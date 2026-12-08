import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Notice } from "@/components/ui/misc";
import { publicEnv } from "@/lib/env";

const supportEmail = publicEnv.NEXT_PUBLIC_SUPPORT_EMAIL;

export const metadata: Metadata = { title: "Help" };

const FAQ = [
  ["When do I get the exact address?", "Right after your booking is paid and confirmed. Before that we show an approximate area so hosts' homes stay private."],
  ["What if the gate is closed or the space is taken?", "Use 'Report a problem' on your active booking. We contact the host and, if it can't be fixed, help you find another space and refund you per the cancellation policy."],
  ["How do hosts get paid?", "Payments go through Razorpay. The host's share is settled to their linked bank account after the booking completes."],
  ["Is my phone number shared?", "Only with the other party of a confirmed booking, and only for coordinating access."],
];

export default function HelpPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Help and support" />
      <Notice tone="danger" title="Emergency?">
        For accidents, threats or anything unsafe, call <a href="tel:112" className="font-semibold underline">112</a> first. Then report it in the app.
      </Notice>
      <Card>
        <CardHeader><CardTitle>Common questions</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {FAQ.map(([q, a]) => (
            <details key={q} className="rounded-md border p-3">
              <summary className="cursor-pointer font-medium">{q}</summary>
              <p className="mt-2 text-sm text-muted-foreground">{a}</p>
            </details>
          ))}
        </CardContent>
      </Card>
      <p className="text-sm text-muted-foreground">
        Support tickets and the AI assistant arrive in later phases.{" "}
        {supportEmail ? (
          <>Until then, email <a className="underline" href={`mailto:${supportEmail}`}>{supportEmail}</a>.</>
        ) : (
          <>Until then, contact the ParkFee team directly.</>
        )}{" "}
        See also our{" "}
        <Link href="/legal/terms" className="underline">Terms</Link>.
      </p>
    </div>
  );
}
