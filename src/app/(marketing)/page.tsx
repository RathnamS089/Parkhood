import Image from "next/image";
import Link from "next/link";
import { cookies } from "next/headers";
import {
  BadgeCheck, CalendarClock, Car, Check, ChevronRight, Clock3, Hand, KeyRound, Lock, MapPin, Plus, ReceiptText, ShieldCheck, Star, Timer, Users, X,
} from "lucide-react";
import { Logo } from "@/components/layout/logo";
import { getSession } from "@/lib/auth";
import { APP_MODE, MOCK_SESSION_COOKIE } from "@/driver/config";
import { DriverRoot } from "@/components/driver/driver-root";
import { HomeScreen } from "@/components/driver/screens/home";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "#how", label: "How it works" },
  { href: "#features", label: "Features" },
  { href: "#host", label: "Hosting" },
  { href: "#faq", label: "FAQ" },
];

const STREET_VS_PARKFEE = [
  { topic: "Finding a spot", street: "Circle until something frees up", us: "Booked before you leave home" },
  { topic: "Will it fit?", street: "You find out when you get there", us: "Checked against the bay and the gate" },
  { topic: "Price", street: "Often unclear until you pay", us: "The full price before you book" },
  { topic: "Overstaying", street: "Fines, clamps or a tow", us: "A published overstay rate, never a clamp" },
  { topic: "Getting in", street: "Ask around", us: "Directions, entry steps and a check-in code" },
];

const STEPS = [
  { title: "Search where you're going", body: "A metro station, a hospital, an office or an address. Spaces are sorted by the walk from there, not from you." },
  { title: "Pick a time that's free", body: "Choose your hours on the timeline. Your vehicle is checked against the bay and the gate before you pay." },
  { title: "Check in at the gate", body: "After you pay you get the exact address, directions and entry steps. Show your code and park." },
];

const EVERYTHING = [
  { icon: BadgeCheck, title: "Reviewed spaces", body: "Each listing and the host's permission to rent it are checked before it goes live." },
  { icon: Lock, title: "Private until booked", body: "Drivers see the area, not the address, until they've paid." },
  { icon: Timer, title: "Extend from your phone", body: "Running late? Add time while the space is still free." },
  { icon: Users, title: "Waiting queue", body: "Join the queue for a booked slot and get five minutes to take it if it frees up." },
  { icon: ReceiptText, title: "Honest receipts", body: "Every fee and tax is on screen before you pay." },
  { icon: Hand, title: "No clamps, no towing", body: "Overstays follow the published rate and support, never a locked wheel." },
  { icon: Star, title: "Real reviews", body: "Only people who completed a booking can rate a space or a driver." },
  { icon: KeyRound, title: "Masked plates", body: "Hosts see your plate as KA •••• 4821, never the full number." },
];

const HOST_POINTS = [
  "Bookable only in the hours you choose",
  "Your address goes only to drivers who've paid",
  "Check drivers in with a code",
  "Paid out to your bank after each booking",
];

const FAQ = [
  ["Is this legal?", "Hosts confirm they own the space or have permission to rent it, and every listing is reviewed before it goes live. Rules differ by building and locality, so hosts check their society or landlord rules."],
  ["What does it cost to list?", "Nothing upfront. ParkFee keeps a commission on each completed booking, shown to hosts before they publish."],
  ["What if the space is blocked when I arrive?", "Report it from your booking. We contact the host, help you find another space nearby, and refund you under the cancellation and refund policy."],
  ["How do payments work?", "Through Razorpay: UPI, cards and net banking. ParkFee never stores your card details."],
  ["Can I cancel?", "Yes. Each space shows its cancellation policy before you book, and the refund you'd get is worked out for you when you cancel."],
];

/** A headline with one phrase set in the serif italic. */
function Em({ children }: { children: React.ReactNode }) {
  return <span className="pf-em text-[1.06em] text-[var(--l-text)]">{children}</span>;
}

function PrimaryLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <Link href={href} className={cn("inline-flex h-12 items-center justify-center gap-1.5 rounded-full bg-[var(--l-accent)] px-6 text-[15px] font-semibold text-[var(--l-accent-ink)] transition-[background-color,transform] hover:bg-[#4ad69f] active:scale-[0.98]", className)}>
      {children}
    </Link>
  );
}
function SecondaryLink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <Link href={href} className={cn("inline-flex h-12 items-center justify-center gap-1.5 rounded-full bg-white/[0.06] px-6 text-[15px] font-semibold text-[var(--l-text)] ring-1 ring-inset ring-white/[0.12] transition-[background-color,transform] hover:bg-white/[0.1] active:scale-[0.98]", className)}>
      {children}
    </Link>
  );
}

function SectionTitle({ children, sub, className, center }: { children: React.ReactNode; sub?: React.ReactNode; className?: string; center?: boolean }) {
  return (
    <div className={cn(center && "mx-auto text-center", className)}>
      <h2 className={cn("text-[clamp(2.1rem,4vw,3.4rem)] font-semibold leading-[1.04] tracking-[-0.035em]", center && "mx-auto max-w-3xl")}>{children}</h2>
      {sub && <p className={cn("mt-5 max-w-xl text-[17px] leading-relaxed text-[var(--l-text-2)]", center && "mx-auto")}>{sub}</p>}
    </div>
  );
}

/** Floating cards over the hero screenshot: what the app tells you at each moment. */
function Float({ className, delay, icon, title, body, tone = "plain" }: { className: string; delay: number; icon: React.ReactNode; title: string; body: string; tone?: "plain" | "ok" }) {
  return (
    <div className={cn("pf-float pf-pop absolute hidden w-[18.5rem] items-center gap-3 p-3.5 pr-4 md:flex", className)} style={{ animationDelay: `${delay}ms` }}>
      <span aria-hidden className={cn("grid size-9 shrink-0 place-items-center rounded-xl [&_svg]:size-[18px]", tone === "ok" ? "bg-[var(--l-accent)] text-[var(--l-accent-ink)]" : "bg-white/[0.08] text-[var(--l-text)]")}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-[15px] font-semibold leading-snug">{title}</span>
        <span className="mt-0.5 block text-[13px] leading-snug text-[var(--l-text-2)]">{body}</span>
      </span>
    </div>
  );
}

function Feature({ title, body, points, image, flip }: {
  title: React.ReactNode; body: string; points: string[]; image: { src: string; w: number; h: number; alt: string; caption?: string }; flip?: boolean;
}) {
  return (
    <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-20">
      <div className={cn(flip && "lg:order-2")}>
        <h3 className="text-[clamp(1.9rem,3.2vw,2.75rem)] font-semibold leading-[1.06] tracking-[-0.03em]">{title}</h3>
        <p className="mt-5 max-w-lg text-[17px] leading-relaxed text-[var(--l-text-2)]">{body}</p>
        <ul className="mt-7 space-y-3">
          {points.map((p) => (
            <li key={p} className="flex items-start gap-3 text-[15px] text-[var(--l-text)]">
              <span aria-hidden className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-[var(--l-accent)]/15 text-[var(--l-accent-text)]"><Check className="size-3" strokeWidth={3} /></span>{p}
            </li>
          ))}
        </ul>
      </div>
      <figure className={cn(flip && "lg:order-1")}>
        <div className="pf-shot"><Image src={image.src} alt={image.alt} width={image.w} height={image.h} sizes="(min-width: 1024px) 560px, 100vw" className="h-auto w-full" /></div>
        {image.caption && <figcaption className="mt-3 text-[13px] text-[var(--l-text-3)]">{image.caption}</figcaption>}
      </figure>
    </div>
  );
}

export default async function LandingPage() {
  // Signed-in drivers get the app's home screen at "/"; visitors get the landing page.
  const session = APP_MODE === "shared" ? await getSession() : (await cookies()).has(MOCK_SESSION_COOKIE) ? { mock: true } : null;
  if (session) return <DriverRoot><HomeScreen /></DriverRoot>;
  const find = "/explore";
  const host = "/register?next=/host/start";
  return (
    <div className="pf-land pf-land-page relative flex min-h-dvh flex-col overflow-x-clip">
      {/* Navigation */}
      <header className="sticky top-0 z-50 border-b border-white/[0.06] bg-[#0a0b0a]/75 backdrop-blur-xl backdrop-saturate-150">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-6 px-6">
          <Logo className="text-[var(--l-text)]" />
          <nav aria-label="Main" className="hidden md:block">
            <ul className="flex items-center gap-1">
              {NAV.map((l) => (
                <li key={l.href}><a href={l.href} className="rounded-full px-3.5 py-2 text-[14px] font-medium text-[var(--l-text-2)] transition-colors hover:text-[var(--l-text)]">{l.label}</a></li>
              ))}
            </ul>
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/login" className="rounded-full px-3.5 py-2 text-[14px] font-medium text-[var(--l-text-2)] transition-colors hover:text-[var(--l-text)]">Sign in</Link>
            <PrimaryLink href={find} className="h-9 px-4 text-[14px]">Find parking</PrimaryLink>
          </div>
        </div>
      </header>

      <main id="main" className="flex-1">
        {/* Hero */}
        <section className="relative">
          <div aria-hidden className="pf-land-glow absolute inset-x-0 top-0 h-[1100px]" />
          <div className="relative mx-auto max-w-[1200px] px-6 pt-20 text-center sm:pt-28">
            <Link href={find} className="group inline-flex items-center gap-2 rounded-full bg-white/[0.05] py-1.5 pl-2 pr-3 text-[13px] font-medium text-[var(--l-text-2)] ring-1 ring-inset ring-white/[0.1] transition-colors hover:bg-white/[0.08]">
              <span className="relative flex size-2 items-center justify-center rounded-full bg-[var(--l-accent)]"><span aria-hidden className="absolute size-2 animate-ping rounded-full bg-[var(--l-accent)] opacity-60 motion-reduce:hidden" /></span>
              Piloting in JP Nagar, Bengaluru
              <span className="inline-flex items-center text-[var(--l-text)]">See spaces<ChevronRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden /></span>
            </Link>
            <h1 className="mx-auto mt-8 max-w-[15ch] text-[clamp(3rem,6.6vw,5.9rem)] font-semibold leading-[0.98] tracking-[-0.045em]">
              Park in a driveway, not on the <Em>footpath.</Em>
            </h1>
            <p className="mx-auto mt-7 max-w-[36rem] text-[clamp(1.06rem,1.4vw,1.25rem)] leading-relaxed text-[var(--l-text-2)]">
              Book a private parking space near where you're going, by the hour, day or month. Homeowners rent out their driveways while they're away.
            </p>
            <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
              <PrimaryLink href={find}>Find parking</PrimaryLink>
              <SecondaryLink href={host}>List your driveway</SecondaryLink>
            </div>
            <p className="mt-5 text-[13px] text-[var(--l-text-3)]">Free to join. You see the full price before you pay.</p>
          </div>

          {/* The app, with what it tells you floating over it */}
          <figure className="relative mx-auto mt-16 max-w-[1200px] px-6 sm:mt-20">
            <div className="relative">
              <div className="pf-shot pf-rise">
                <Image src="/landing/app-explore.webp" alt="The ParkFee web app: a map of Jayanagar with price pins, and a list of five free spaces near Jayanagar Metro." width={2400} height={1500} sizes="(min-width: 1248px) 1152px, 100vw" priority className="h-auto w-full" />
              </div>
              <Float className="-left-10 top-[40%] lg:-left-20" delay={500} tone="ok" icon={<MapPin />} title="5 free for your time" body="Near Jayanagar Metro, by walking distance" />
              <Float className="-right-10 top-[16%] lg:-right-20" delay={700} tone="ok" icon={<Car />} title="Fits your Swift" body="Checked against the bay and the gate" />
              <Float className="-bottom-9 right-[8%]" delay={900} icon={<CalendarClock />} title="Tomorrow, 6:30 to 9 PM" body="Held for you while you pay" />
              <Float className="-bottom-11 left-[3%]" delay={1100} icon={<Lock />} title="Address after booking" body="Until then you see only the area" />
            </div>
            <figcaption className="mt-16 text-center text-[13px] text-[var(--l-text-3)] md:mt-20">The ParkFee web app, with example spaces. Map data © OpenStreetMap contributors.</figcaption>
          </figure>
        </section>

        {/* Street vs ParkFee */}
        <section className="mx-auto max-w-[1200px] px-6 pt-32 sm:pt-40">
          <SectionTitle center sub="In busy neighbourhoods, a spot means circling, then parking where you shouldn't. Meanwhile driveways sit empty all day while their owners are at work.">
            Stop circling the block. <Em>Book the spot.</Em>
          </SectionTitle>
          <div className="mx-auto mt-14 grid max-w-4xl gap-4 md:grid-cols-2">
            <div className="rounded-3xl bg-[var(--l-surface)] p-7 ring-1 ring-inset ring-white/[0.06]">
              <p className="text-[15px] font-semibold text-[var(--l-text-2)]">On the street</p>
              <dl className="mt-6 space-y-5">
                {STREET_VS_PARKFEE.map((r) => (
                  <div key={r.topic} className="flex items-start gap-3">
                    <span aria-hidden className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-white/[0.07] text-[var(--l-text-3)]"><X className="size-3" strokeWidth={3} /></span>
                    <div><dt className="text-[13px] text-[var(--l-text-3)]">{r.topic}</dt><dd className="text-[15px] text-[var(--l-text-2)]">{r.street}</dd></div>
                  </div>
                ))}
              </dl>
            </div>
            <div className="rounded-3xl bg-[linear-gradient(180deg,rgb(52_200_143/0.12),rgb(52_200_143/0.03))] p-7 ring-1 ring-inset ring-[var(--l-accent)]/35">
              <p className="text-[15px] font-semibold text-[var(--l-accent-text)]">With ParkFee</p>
              <dl className="mt-6 space-y-5">
                {STREET_VS_PARKFEE.map((r) => (
                  <div key={r.topic} className="flex items-start gap-3">
                    <span aria-hidden className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-[var(--l-accent)] text-[var(--l-accent-ink)]"><Check className="size-3" strokeWidth={3} /></span>
                    <div><dt className="text-[13px] text-[var(--l-text-3)]">{r.topic}</dt><dd className="text-[15px] font-medium text-[var(--l-text)]">{r.us}</dd></div>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </section>

        {/* How it works: a real sequence, so it's numbered */}
        <section id="how" className="mx-auto max-w-[1200px] scroll-mt-20 px-6 pt-32 sm:pt-40">
          <SectionTitle>From search to parked in <Em>three steps.</Em></SectionTitle>
          <ol className="mt-14 grid gap-4 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.title} className="rounded-3xl bg-[var(--l-surface)] p-7 ring-1 ring-inset ring-white/[0.06]">
                <span aria-hidden className="grid size-10 place-items-center rounded-full bg-white/[0.06] text-[17px] font-semibold tabular-nums ring-1 ring-inset ring-white/[0.1]">{i + 1}</span>
                <h3 className="mt-8 text-[20px] font-semibold tracking-[-0.02em]">{s.title}</h3>
                <p className="mt-2.5 text-[15px] leading-relaxed text-[var(--l-text-2)]">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Features with the real screens */}
        <section id="features" className="mx-auto max-w-[1200px] scroll-mt-20 space-y-32 px-6 pt-32 sm:space-y-40 sm:pt-40">
          <Feature
            title={<>See if it <Em>fits</Em> before you drive over.</>}
            body="Add your vehicle once. We compare its length, width and height with each bay and the gate, and show you the result in 3D."
            points={["Sizes from the model's published dimensions", "20 cm to spare at the gate, or we say so", "Only spaces your vehicle fits in the results"]}
            image={{ src: "/landing/fit.webp", w: 1424, h: 1010, alt: "A red hatchback parked inside a marked bay in 3D, with the note Fits Driveway bay." }}
          />
          <Feature flip
            title={<>Only the time that's <Em>really</Em> free.</>}
            body="Pick your hours on the timeline. Every slot is checked on the server and held while you pay, so two people can never book the same time."
            points={["Green is free, red is booked", "Book by the hour, day or month", "Booked? Join the waiting queue instead"]}
            image={{ src: "/landing/timeline.webp", w: 1536, h: 828, alt: "The booking timeline for tomorrow, with 6:30 to 9:00 PM selected and marked as free." }}
          />
          <Feature
            title={<>The exact spot, once you've <Em>booked.</Em></>}
            body="Before you book you see the neighbourhood, not the house. After you pay you get the entrance view with your bay marked, directions to the gate and the host's entry steps."
            points={["Addresses stay private until payment", "A check-in code for the gate", "Extend from your phone if you're running late"]}
            image={{ src: "/demo/places/l9-entrance.jpg", w: 1120, h: 700, alt: "A 3D street view with a pin marking Your bay at the entrance.", caption: "Example entrance view. Map data © OpenStreetMap contributors, OpenMapTiles, OpenFreeMap." }}
          />
        </section>

        {/* Everything else */}
        <section className="mx-auto max-w-[1200px] px-6 pt-32 sm:pt-40">
          <SectionTitle>Everything <Em>else,</Em> too.</SectionTitle>
          <ul className="mt-14 grid gap-px overflow-hidden rounded-3xl bg-white/[0.07] ring-1 ring-inset ring-white/[0.07] sm:grid-cols-2 lg:grid-cols-4">
            {EVERYTHING.map(({ icon: Icon, title, body }) => (
              <li key={title} className="bg-[var(--l-bg)] p-7">
                <Icon aria-hidden className="size-5 text-[var(--l-accent-text)]" />
                <h3 className="mt-5 text-[16px] font-semibold tracking-[-0.01em]">{title}</h3>
                <p className="mt-1.5 text-[14px] leading-relaxed text-[var(--l-text-2)]">{body}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* Hosting */}
        <section id="host" className="mx-auto max-w-[1200px] scroll-mt-20 px-6 pt-32 sm:pt-40">
          <div className="grid items-center gap-12 overflow-hidden rounded-[32px] bg-[var(--l-surface)] p-8 ring-1 ring-inset ring-white/[0.07] sm:p-12 lg:grid-cols-[1.1fr_0.9fr] lg:p-16">
            <div>
              <p className="text-[15px] font-medium text-[var(--l-accent-text)]">For homeowners</p>
              <h2 className="mt-4 text-[clamp(2.1rem,4vw,3.4rem)] font-semibold leading-[1.04] tracking-[-0.035em]">Your driveway is empty from <Em>9 to 6.</Em></h2>
              <p className="mt-5 max-w-lg text-[17px] leading-relaxed text-[var(--l-text-2)]">List it in a few minutes. It goes live once our team has checked it, and it's only bookable in the hours you choose.</p>
              <ul className="mt-7 grid gap-3 sm:grid-cols-2">
                {HOST_POINTS.map((p) => (
                  <li key={p} className="flex items-start gap-3 text-[15px]"><span aria-hidden className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-[var(--l-accent)]/15 text-[var(--l-accent-text)]"><Check className="size-3" strokeWidth={3} /></span>{p}</li>
                ))}
              </ul>
              <div className="mt-9 flex flex-wrap gap-3">
                <PrimaryLink href={host}>Start hosting</PrimaryLink>
                <SecondaryLink href="/legal/host-agreement">Read the host agreement</SecondaryLink>
              </div>
            </div>
            {/* What a host keeps from one booking */}
            <div className="rounded-3xl bg-[var(--l-bg)] p-7 ring-1 ring-inset ring-white/[0.08]" role="group" aria-label="Example earnings">
              <div className="flex items-center justify-between text-[13px] text-[var(--l-text-3)]"><span>Example booking</span><span className="inline-flex items-center gap-1.5"><Clock3 className="size-3.5" aria-hidden />Fri, 6 to 9 PM</span></div>
              <p className="mt-6 text-[15px] text-[var(--l-text-2)]">You receive</p>
              <p className="mt-1 text-[56px] font-semibold leading-none tracking-[-0.04em] tabular-nums">₹85</p>
              <dl className="mt-7 space-y-3 border-t border-white/[0.08] pt-5 text-[15px] tabular-nums">
                <div className="flex justify-between"><dt className="text-[var(--l-text-2)]">Driver pays for 3 hours</dt><dd>₹100</dd></div>
                <div className="flex justify-between"><dt className="text-[var(--l-text-2)]">ParkFee commission (15%)</dt><dd>−₹15</dd></div>
                <div className="flex justify-between font-semibold"><dt>Paid to your bank</dt><dd>₹85</dd></div>
              </dl>
              <p className="mt-5 text-[13px] leading-relaxed text-[var(--l-text-3)]">Settled through Razorpay after the booking completes. The commission is set by the platform and shown before you publish.</p>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="mx-auto grid max-w-[1200px] scroll-mt-20 gap-12 px-6 pt-32 sm:pt-40 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <SectionTitle>Questions, <Em>answered.</Em></SectionTitle>
            <p className="mt-5 text-[15px] text-[var(--l-text-2)]">Something else? <Link href="/help" className="font-medium text-[var(--l-text)] underline decoration-white/30 underline-offset-4 hover:decoration-white">Ask us</Link>.</p>
          </div>
          <div className="divide-y divide-white/[0.08] border-y border-white/[0.08]">
            {FAQ.map(([q, a]) => (
              <details key={q} className="group py-1">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 rounded-xl py-5 text-[17px] font-medium [&::-webkit-details-marker]:hidden">
                  {q}
                  <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-white/[0.06] text-[var(--l-text-2)] transition-transform duration-300 group-open:rotate-45"><Plus className="size-4" /></span>
                </summary>
                <p className="max-w-2xl pb-6 pr-12 text-[15px] leading-relaxed text-[var(--l-text-2)]">{a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* Final call */}
        <section className="relative mt-32 overflow-hidden sm:mt-40">
          <div aria-hidden className="pf-land-glow absolute inset-0 rotate-180" />
          <div className="relative mx-auto max-w-[1200px] px-6 py-28 text-center sm:py-36">
            <h2 className="mx-auto max-w-3xl text-[clamp(2.4rem,5vw,4.4rem)] font-semibold leading-[1.02] tracking-[-0.04em]">Find a space for <Em>tonight.</Em></h2>
            <p className="mx-auto mt-5 max-w-md text-[17px] text-[var(--l-text-2)]">Search where you're going and see what's free. No account needed to look.</p>
            <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
              <PrimaryLink href={find}>Find parking</PrimaryLink>
              <SecondaryLink href="/register">Create an account</SecondaryLink>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/[0.07]">
        <div className="mx-auto grid max-w-[1200px] gap-10 px-6 py-14 sm:grid-cols-[1.4fr_1fr_1fr]">
          <div>
            <Logo className="text-[var(--l-text)]" />
            <p className="mt-4 max-w-xs text-[14px] leading-relaxed text-[var(--l-text-3)]">Private parking by the hour, day or month. Made in Bengaluru.</p>
          </div>
          <nav aria-label="Product" className="space-y-3 text-[14px]">
            <p className="font-medium">Product</p>
            <ul className="space-y-2.5 text-[var(--l-text-2)]">
              <li><Link href={find} className="hover:text-[var(--l-text)]">Find parking</Link></li>
              <li><Link href={host} className="hover:text-[var(--l-text)]">Become a host</Link></li>
              <li><Link href="/login" className="hover:text-[var(--l-text)]">Sign in</Link></li>
              <li><Link href="/help" className="hover:text-[var(--l-text)]">Help and contact</Link></li>
            </ul>
          </nav>
          <nav aria-label="Legal" className="space-y-3 text-[14px]">
            <p className="font-medium">Legal</p>
            <ul className="space-y-2.5 text-[var(--l-text-2)]">
              <li><Link href="/legal/terms" className="hover:text-[var(--l-text)]">Terms</Link></li>
              <li><Link href="/legal/privacy" className="hover:text-[var(--l-text)]">Privacy</Link></li>
              <li><Link href="/legal/host-agreement" className="hover:text-[var(--l-text)]">Host agreement</Link></li>
              <li><Link href="/legal/cancellation" className="hover:text-[var(--l-text)]">Cancellation and refunds</Link></li>
            </ul>
          </nav>
        </div>
        <div className="border-t border-white/[0.07]">
          <p className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-x-2 gap-y-1 px-6 py-6 text-[13px] text-[var(--l-text-3)]"><ShieldCheck className="size-3.5" aria-hidden />© {new Date().getFullYear()} ParkFee, Bengaluru. Map data © OpenStreetMap contributors.</p>
        </div>
      </footer>
    </div>
  );
}
