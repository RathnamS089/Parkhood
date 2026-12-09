import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/layout/logo";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { StreetPoster } from "@/components/marketing/street-poster";
import { MapPreview } from "@/components/marketing/map-preview";
import { EveningTimeline } from "@/components/marketing/evening-timeline";
import { Reveal } from "@/components/marketing/reveal";
import { getSession } from "@/lib/auth";
import { cookies } from "next/headers";
import { APP_MODE, MOCK_SESSION_COOKIE } from "@/driver/config";
import { DriverRoot } from "@/components/driver/driver-root";
import { HomeScreen } from "@/components/driver/screens/home";
import { HeroSearch } from "./hero-search";

const NAV = [
  { href: "#how", label: "How it works" },
  { href: "#receipt", label: "Pricing" },
  { href: "#host", label: "Hosting" },
  { href: "#faq", label: "FAQ" },
];

// An example evening, to show the flow. Times are illustrative.
const STEPS = [
  { time: "18:40", title: "Search where you're going", body: "Type a metro station, hospital, office or address. Spaces are sorted by walking distance from your destination, not from you." },
  { time: "18:42", title: "Book a slot that's really free", body: "Availability is checked on the server and the space is held while you pay, so two people can never book the same slot." },
  { time: "19:05", title: "Navigate, check in, park", body: "After payment you get the exact address, directions and entry steps. Check in at the gate with a one-time code or QR." },
  { time: "21:00", title: "Check out, get a receipt", body: "Leave when your time is up, or extend from your phone if the space is still free. Then rate each other." },
];

const RULES = [
  ["Every space is reviewed.", "Our team checks each listing and the host's permission to rent it before it can be booked. Nothing is marked verified unless it was."],
  ["Addresses stay private.", "Drivers see an approximate area until they have paid. Entry instructions are shared only for confirmed bookings."],
  ["Reviews come from real bookings.", "You can only rate a space or a driver after a completed booking."],
  ["No clamps, no towing.", "Overstays are handled through the disclosed policy and support, never by locking anyone's car."],
];

const FAQ = [
  ["Is this legal?", "Hosts confirm they own the space or have permission to rent it, and every listing is reviewed before it goes live. Rules differ by building and locality, so hosts are responsible for checking their society or landlord rules."],
  ["What does it cost to list?", "Nothing upfront. ParkFee takes a commission on each completed booking, shown clearly to hosts before they publish."],
  ["What if the space is blocked when I arrive?", "Report it from your booking. We contact the host, help you find another space nearby, and refund you according to the cancellation and refund policy."],
  ["How are payments handled?", "Through Razorpay (UPI, cards, net banking). ParkFee never stores your card details."],
];

function ReceiptLine({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex items-baseline gap-2 py-1.5 ${strong ? "font-semibold" : ""}`}>
      <span>{label}</span>
      <span aria-hidden className="flex-1 translate-y-[-3px] border-b-2 border-dotted border-ink/25" />
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

export default async function LandingPage() {
  // Signed-in drivers get the app's home screen at "/"; visitors get the landing page.
  const session = APP_MODE === "shared" ? await getSession() : (await cookies()).has(MOCK_SESSION_COOKIE) ? { mock: true } : null;
  if (session) return <DriverRoot><HomeScreen /></DriverRoot>;
  const start = "/explore";
  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-clip">
      <header className="mx-auto flex h-20 w-full max-w-[1320px] items-center justify-between px-5 sm:px-8">
        <Logo />
        <nav aria-label="Main" className="hidden md:block">
          <ul className="flex items-center">
            {NAV.map((l) => (
              <li key={l.href}>
                <a href={l.href} className="pf-underline mx-3 py-1 text-[15px] font-medium">{l.label}</a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex items-center gap-4">
          <div className="hidden lg:block"><ThemeToggle /></div>
          {session ? (
            <Link href="/" className="pf-underline text-[15px] font-semibold">Open app</Link>
          ) : (
            <Link href="/login" className="pf-underline text-[15px] font-semibold">Sign in</Link>
          )}
        </div>
      </header>

      <main id="main" className="flex-1">
        {/* Hero */}
        <section className="pb-16 pt-6 sm:pt-10 lg:pb-24">
          <div className="mx-auto grid max-w-[1320px] items-end gap-12 px-5 sm:px-8 lg:grid-cols-[1.05fr_1fr] lg:gap-14">
            <div className="lg:pb-6">
              <p className="mb-5 font-mono text-[13px] text-muted-foreground">Pilot: JP Nagar, Bengaluru</p>
              <h1 className="font-display text-[clamp(3.8rem,10.5vw,9.4rem)] font-black leading-[0.84]">
                <span className="block">Park in a</span>
                <span className="block">driveway,</span>
                <span className="block text-deep dark:text-pop">not the</span>
                <span className="block text-deep dark:text-pop">footpath.</span>
              </h1>
              <p className="mt-8 max-w-[34rem] text-[clamp(1.05rem,1.5vw,1.25rem)] leading-[1.5] text-foreground/80">
                ParkFee lets homeowners rent out unused parking by the hour, day or month, and lets drivers book a guaranteed spot before they leave home.
              </p>
              <div className="mt-8 max-w-xl"><HeroSearch signedIn={!!session} /></div>
              <p className="mt-6 font-mono text-[13px] text-muted-foreground">Hourly · daily · weekly · monthly</p>
            </div>
            <StreetPoster />
          </div>
        </section>

        {/* Problem */}
        <section className="mx-auto max-w-[1320px] px-5 py-16 sm:px-8">
          <Reveal className="grid gap-10 lg:grid-cols-2">
            <h2 className="font-display text-[clamp(2.8rem,6vw,5.2rem)] font-black leading-[0.88]">
              Drivers circle the block. <span className="text-deep dark:text-pop">Driveways sit empty.</span>
            </h2>
            <div className="space-y-5 text-lg leading-relaxed text-foreground/80 lg:pt-3">
              <p>In busy neighbourhoods, finding a spot means circling, then parking where you shouldn't and risking a fine or a tow.</p>
              <p>Meanwhile, private spaces sit empty all day while their owners are at work. ParkFee matches the two: owners choose exactly when their space is bookable, and drivers only see spaces that are genuinely free and fit their vehicle.</p>
            </div>
          </Reveal>
        </section>

        {/* Interactive search preview */}
        <section className="mx-auto max-w-[1320px] px-5 pb-20 sm:px-8">
          <Reveal>
            <p className="font-mono text-[13px] text-muted-foreground">Try it</p>
            <h2 className="mt-3 mb-8 font-display text-[clamp(2.8rem,6vw,5.2rem)] font-black leading-[0.88]">Only what's free, <span className="text-deep dark:text-pop">only what fits.</span></h2>
          </Reveal>
          <Reveal delay={0.1}><MapPreview /></Reveal>
        </section>

        {/* How it works: one evening */}
        <section id="how" className="scroll-mt-10 bg-night py-20 text-paper">
          <div className="mx-auto max-w-[1320px] px-5 sm:px-8">
            <p className="font-mono text-[13px] text-paper/60">One evening, start to finish</p>
            <h2 className="mt-3 font-display text-[clamp(2.8rem,6vw,5.2rem)] font-black leading-[0.88]">How ParkFee works.</h2>
            <EveningTimeline steps={STEPS} />
          </div>
        </section>

        {/* Receipt */}
        <section id="receipt" className="scroll-mt-10 mx-auto grid max-w-[1320px] items-center gap-12 px-5 py-24 sm:px-8 lg:grid-cols-[1.1fr_0.9fr]">
          <div>
            <h2 className="font-display text-[clamp(2.8rem,6vw,5.2rem)] font-black leading-[0.88]">Every booking, <br />one honest receipt.</h2>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-foreground/80">
              You see every fee and tax before you pay. Hosts see exactly what they earn. ParkFee keeps a commission from the host's side, set openly by the platform.
            </p>
            <div className="mt-8 border-t-2 border-foreground pt-6">
              <p className="font-mono text-xs text-muted-foreground">Host's view</p>
              <p className="mt-2 font-display text-3xl font-extrabold leading-none">₹100 booked, ₹85 to you.</p>
              <p className="mt-2 max-w-md text-sm text-foreground/75">Earnings are settled to your bank through Razorpay after the booking completes.</p>
            </div>
          </div>
          <Reveal className="mx-auto w-full max-w-sm -rotate-[1.5deg] transition-transform duration-500 hover:rotate-0">
            <div className="relative z-10 mx-[-10px] h-5 rounded-full bg-ink" aria-hidden />
            <div className="pf-zigzag -mt-2.5 bg-thermal px-7 pb-10 pt-8 font-mono text-[13px] text-ink shadow-[0_30px_60px_-30px_rgba(7,20,43,0.5)]">
              <p className="text-center font-display text-3xl font-black">ParkFee</p>
              <p className="mt-2 text-center text-ink/70">Example receipt</p>
              <p className="text-center text-ink/70">JP Nagar 6th Phase · Space A</p>
              <p className="text-center text-ink/70">Fri 18:00 to 21:00 IST</p>
              <div className="my-5 border-t-2 border-dashed border-ink/30" />
              <ReceiptLine label="Parking, 3 h" value="₹100" />
              <ReceiptLine label="Service fee" value="₹0" />
              <ReceiptLine label="Taxes" value="As shown" />
              <div className="-mx-2 my-2 rounded-[4px] bg-pop px-2">
                <ReceiptLine label="You pay" value="₹100" strong />
              </div>
              <div className="my-5 border-t-2 border-dashed border-ink/30" />
              <ReceiptLine label="Host receives" value="₹85" />
              <ReceiptLine label="ParkFee commission" value="₹15" />
              <p className="mt-6 text-center text-ink/60">Commission is 15% and set by the platform.</p>
            </div>
          </Reveal>
        </section>

        {/* Ticket cards */}
        <section id="host" className="scroll-mt-10 mx-auto max-w-[1100px] space-y-5 px-5 pb-24 sm:px-8">
          <div className="pf-ticket transition-transform duration-500 hover:-translate-y-1 grid gap-6 rounded-[22px] bg-card p-7 sm:p-9 md:grid-cols-[1fr_auto]" style={{ ["--cut" as string]: "74%" }}>
            <div>
              <h2 className="font-display text-6xl font-black leading-none">Drivers</h2>
              <ul className="mt-6 grid gap-3 text-[15px] sm:grid-cols-2">
                {["Hourly to monthly bookings", "Only spaces your vehicle fits", "Full price before you pay", "Directions to the gate"].map((t) => (
                  <li key={t} className="flex items-center gap-3"><span aria-hidden className="size-2 rounded-[2px] bg-foreground/70" />{t}</li>
                ))}
              </ul>
            </div>
            <div className="flex flex-col justify-between gap-4 border-dashed border-foreground/30 md:border-l-2 md:pl-9">
              <p className="font-mono text-xs text-muted-foreground">Admit one vehicle<br />Any time it's free</p>
              <Button asChild variant="outline" size="lg"><Link href={start}>Find parking</Link></Button>
            </div>
          </div>
          <div className="pf-ticket transition-transform duration-500 hover:-translate-y-1 grid gap-6 rounded-[22px] bg-pop p-7 text-ink sm:p-9 md:grid-cols-[1fr_auto]" style={{ ["--cut" as string]: "74%" }}>
            <div>
              <h2 className="font-display text-6xl font-black leading-none">Homeowners</h2>
              <ul className="mt-6 grid gap-3 text-[15px] sm:grid-cols-2">
                {["Bookable only when you're away", "Address shared only after payment", "Check drivers in with a code or QR", "You approve every price change"].map((t) => (
                  <li key={t} className="flex items-center gap-3"><span aria-hidden className="size-2 rounded-[2px] bg-ink/70" />{t}</li>
                ))}
              </ul>
            </div>
            <div className="flex flex-col justify-between gap-4 border-dashed border-ink/40 md:border-l-2 md:pl-9">
              <p className="font-mono text-xs text-ink/70">Your driveway<br />Weekdays 9 to 6</p>
              <Link href={session ? "/host/start" : "/register?next=/host/start"}
                className="inline-flex h-13 items-center justify-center gap-2 rounded-full border-2 border-ink px-7 font-semibold transition-colors hover:bg-ink hover:text-pop">
                Become a host <ArrowRight className="size-4" />
              </Link>
            </div>
          </div>
        </section>

        {/* House rules */}
        <section className="border-y-2 border-foreground/10">
          <div className="mx-auto grid max-w-[1320px] gap-12 px-5 py-20 sm:px-8 lg:grid-cols-[0.8fr_1.2fr]">
            <h2 className="font-display text-[clamp(2.8rem,6vw,5.2rem)] font-black leading-[0.88]">House rules.</h2>
            <ol className="divide-y-2 divide-foreground/10">
              {RULES.map(([title, body], i) => (
                <li key={title} className="group grid grid-cols-[3rem_1fr] gap-4 py-6 first:pt-0">
                  <span className="font-display text-4xl font-black leading-none text-deep transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110 dark:text-pop">{String(i + 1).padStart(2, "0")}</span>
                  <div>
                    <h3 className="text-lg font-semibold">{title}</h3>
                    <p className="mt-1 text-foreground/75">{body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="scroll-mt-10 mx-auto max-w-3xl px-5 py-20 sm:px-8">
          <h2 className="font-display text-6xl font-black leading-none">Questions.</h2>
          <div className="mt-8 space-y-3">
            {FAQ.map(([q, a]) => (
              <details key={q} className="group rounded-[18px] bg-card p-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-lg font-semibold">
                  {q}
                  <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full border-2 border-foreground font-mono text-sm transition-transform group-open:rotate-45">+</span>
                </summary>
                <p className="mt-3 text-foreground/75">{a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* Final call */}
        <section className="px-5 pb-20 sm:px-8">
          <div className="relative mx-auto max-w-[1320px] overflow-hidden rounded-[28px] bg-deep px-7 py-16 text-paper sm:px-14">
            <div aria-hidden className="pf-halftone absolute -right-16 -top-16 size-72 rounded-full text-pop/80" />
            <h2 className="relative max-w-3xl font-display text-[clamp(2.8rem,7vw,6rem)] font-black leading-[0.86]">
              Your driveway is empty from 9 to 6.
            </h2>
            <p className="relative mt-5 max-w-xl text-lg text-paper/85">List it in a few minutes. It goes live once our team has checked it.</p>
            <div className="relative mt-8 flex flex-wrap items-center gap-6">
              <Button asChild variant="accent" size="lg"><Link href={session ? "/host/start" : "/register?next=/host/start"}>Start hosting</Link></Button>
              <Link href={start} className="pf-underline font-semibold">Or find parking</Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t-2 border-foreground/10">
        <div className="mx-auto flex max-w-[1320px] flex-wrap items-center justify-between gap-4 px-5 py-8 text-sm text-muted-foreground sm:px-8">
          <p className="font-mono text-xs">© {new Date().getFullYear()} ParkFee · Bengaluru</p>
          <nav aria-label="Legal" className="flex flex-wrap gap-5">
            <Link className="pf-underline" href="/legal/terms">Terms</Link>
            <Link className="pf-underline" href="/legal/privacy">Privacy</Link>
            <Link className="pf-underline" href="/legal/host-agreement">Host agreement</Link>
            <Link className="pf-underline" href="/legal/cancellation">Cancellation and refunds</Link>
            <Link className="pf-underline" href="/help">Contact</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
