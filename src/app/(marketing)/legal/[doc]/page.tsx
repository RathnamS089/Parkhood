import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Logo } from "@/components/layout/logo";
import { Notice } from "@/components/ui/misc";
import { LEGAL_DOCS, LEGAL_VERSION } from "@/content/legal";

export function generateStaticParams() {
  return Object.keys(LEGAL_DOCS).map((doc) => ({ doc }));
}

export async function generateMetadata({ params }: PageProps<"/legal/[doc]">): Promise<Metadata> {
  const { doc } = await params;
  return { title: LEGAL_DOCS[doc]?.title ?? "Legal" };
}

export default async function LegalPage({ params }: PageProps<"/legal/[doc]">) {
  const { doc } = await params;
  const d = LEGAL_DOCS[doc];
  if (!d) notFound();
  return (
    <div className="mx-auto max-w-2xl px-5 py-8">
      <Logo />
      <main id="main" className="mt-8">
        <h1 className="font-display text-5xl font-black leading-[0.9]">{d.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">Version {LEGAL_VERSION}</p>
        <div className="my-6"><Notice tone="warning" title="Pilot draft">This document is a working draft for the ParkFee pilot and is pending legal review.</Notice></div>
        <div className="space-y-6">
          {d.sections.map(([h, body]) => (
            <section key={h}>
              <h2 className="font-semibold">{h}</h2>
              <p className="mt-1 text-muted-foreground">{body}</p>
            </section>
          ))}
        </div>
        <nav className="mt-10 flex flex-wrap gap-3 border-t pt-6 text-sm">
          {Object.entries(LEGAL_DOCS).map(([slug, x]) => (
            <Link key={slug} href={`/legal/${slug}`} className={slug === doc ? "font-medium" : "text-muted-foreground"}>{x.title}</Link>
          ))}
        </nav>
      </main>
    </div>
  );
}
