import Link from "next/link";
import { ArrowRight, BadgeCheck, CalendarClock, Car, Clock, Home, KeyRound, Lock, MapPin, Navigation, ShieldCheck, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Logo } from "@/components/layout/logo";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { getSession } from "@/lib/auth";
import { HeroSearch } from "./hero-search";

const STEPS = [
  { Icon: MapPin, title: "Search where you're going", body: "Enter a metro station, hospital, office or address. We show spaces by walking distance from your destination, not just from you." },
  { Icon: CalendarClock, title: "Book a time that's really free", body: "Availability is checked on the server and the space is held while you pay, so two people can never book the same slot." },
  { Icon: Navigation, title: "Navigate, check in, park", body: "After payment you get the exact address, directions and entry steps. Check in with a code or QR at the gate." },
];

const FAQ = [
  ["Is this legal?", "Hosts confirm they own the space or have permission to rent it, and every listing is reviewed before it goes live. Rules differ by building and locality, so hosts are responsible for checking their society or landlord rules."],
  ["What does it cost to list?", "Nothing upfront. ParkFee takes a commission on each completed booking, shown clearly to hosts before they publish."],
  ["What if the space is blocked when I arrive?", "Report it from your booking. We contact the host, help you find another space nearby, and refund you according to the cancellation and refund policy."],
  ["How are payments handled?", "Through Razorpay (UPI, cards, net banking). ParkFee never stores your card details."],
];

export default async function LandingPage() {
  const session = await getSession();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-4">
        <Logo />
        <nav className="flex items-center gap-2">
          <div className="hidden sm:block"><ThemeToggle /></div>
          {session ? (
            <Button asChild size="sm"><Link href="/explore">Open app</Link></Button>
          ) : (
            <>
              <Button asChild variant="ghost" size="sm"><Link href="/login">Sign in</Link></Button>
              <Button asChild size="sm"><Link href="/signup">Get started</Link></Button>
            </>
          )}
        </nav>
      </header>

      <main id="main" className="flex-1">
        <section className="mx-auto max-w-6xl px-5 pb-16 pt-10 md:pt-20">
          <p className="mb-4 inline-flex items-center gap-2 rounded-full bg-accent-soft px-3 py-1 text-xs font-medium text-accent">
            Launching in JP Nagar, Bengaluru
          </p>
          <h1 className="max-w-3xl text-4xl font-semibold tracking-tight md:text-6xl">
            Park in someone's empty driveway, <span className="text-accent">not on the footpath.</span>
          </h1>
          <p className="mt-5 max-w-xl text-lg text-muted-foreground">
            ParkFee lets homeowners rent out unused parking by the hour, day or month, and lets drivers book a guaranteed spot before they leave.
          </p>
          <div className="mt-8 max-w-xl"><HeroSearch signedIn={!!session} /></div>
        </section>

        <section className="border-y bg-muted/50">
          <div className="mx-auto grid max-w-6xl gap-8 px-5 py-14 md:grid-cols-2">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight">The parking problem</h2>
              <p className="mt-3 text-muted-foreground">
                In busy neighbourhoods, drivers circle for 15 minutes, then park where they shouldn't and risk a fine or a tow. Meanwhile,
                thousands of private spaces sit empty all day while their owners are at work.
              </p>
            </div>
            <div>
              <h2 className="text-2xl font-semibold tracking-tight">The fix</h2>
              <p className="mt-3 text-muted-foreground">
                Match the two. Owners choose exactly when their space is bookable. Drivers see only spaces that are genuinely free and fit their vehicle.
              </p>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-16">
          <h2 className="text-2xl font-semibold tracking-tight">How ParkFee works</h2>
          <ol className="mt-8 grid gap-4 md:grid-cols-3">
            {STEPS.map(({ Icon, title, body }, i) => (
              <li key={title}>
                <Card className="h-full p-5">
                  <div className="flex items-center gap-3">
                    <span className="grid size-9 place-items-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">{i + 1}</span>
                    <Icon className="size-5 text-accent" aria-hidden />
                  </div>
                  <h3 className="mt-4 font-semibold">{title}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{body}</p>
                </Card>
              </li>
            ))}
          </ol>
        </section>

        <section className="mx-auto grid max-w-6xl gap-4 px-5 pb-16 md:grid-cols-2">
          <Card className="p-6">
            <Car className="size-6 text-accent" aria-hidden />
            <h2 className="mt-3 text-xl font-semibold">For drivers</h2>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              <li className="flex gap-2"><Clock className="size-4 shrink-0 translate-y-0.5" aria-hidden />Hourly, daily, weekly or monthly bookings</li>
              <li className="flex gap-2"><BadgeCheck className="size-4 shrink-0 translate-y-0.5" aria-hidden />Only spaces your vehicle fits, with real dimensions</li>
              <li className="flex gap-2"><Wallet className="size-4 shrink-0 translate-y-0.5" aria-hidden />Full price breakdown before you pay</li>
            </ul>
          </Card>
          <Card className="p-6" id="host">
            <Home className="size-6 text-accent" aria-hidden />
            <h2 className="mt-3 text-xl font-semibold">For homeowners</h2>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              <li className="flex gap-2"><CalendarClock className="size-4 shrink-0 translate-y-0.5" aria-hidden />Bookable only when you're away, on a weekly schedule</li>
              <li className="flex gap-2"><Lock className="size-4 shrink-0 translate-y-0.5" aria-hidden />Address shared only with paid, confirmed drivers</li>
              <li className="flex gap-2"><KeyRound className="size-4 shrink-0 translate-y-0.5" aria-hidden />Check drivers in with a one-time code or QR</li>
            </ul>
            <Button asChild variant="accent" className="mt-5">
              <Link href={session ? "/host/start" : "/signup?next=/host/start"}>Become a host <ArrowRight /></Link>
            </Button>
          </Card>
        </section>

        <section className="border-y bg-muted/50">
          <div className="mx-auto max-w-6xl px-5 py-14">
            <div className="flex items-center gap-2"><ShieldCheck className="size-6 text-accent" aria-hidden /><h2 className="text-2xl font-semibold tracking-tight">Safety and trust</h2></div>
            <div className="mt-6 grid gap-6 text-sm text-muted-foreground md:grid-cols-3">
              <p><strong className="text-foreground">Reviewed listings.</strong> Every space is checked by our team before it can be booked. We never label a space verified unless it has been.</p>
              <p><strong className="text-foreground">Real reviews only.</strong> Ratings can only be left after a completed booking.</p>
              <p><strong className="text-foreground">Help when it goes wrong.</strong> Report a blocked gate, a vehicle that won't fit or damage from the booking itself, and we step in.</p>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-3xl px-5 py-16">
          <h2 className="text-2xl font-semibold tracking-tight">Questions</h2>
          <div className="mt-6 space-y-2">
            {FAQ.map(([q, a]) => (
              <details key={q} className="rounded-lg border p-4">
                <summary className="cursor-pointer font-medium">{q}</summary>
                <p className="mt-2 text-sm text-muted-foreground">{a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-8 text-sm text-muted-foreground">
          <p>© {new Date().getFullYear()} ParkFee · Bengaluru</p>
          <nav className="flex flex-wrap gap-4">
            <Link href="/legal/terms">Terms</Link>
            <Link href="/legal/privacy">Privacy</Link>
            <Link href="/legal/host-agreement">Host agreement</Link>
            <Link href="/legal/cancellation">Cancellation and refunds</Link>
            <Link href="/help">Contact</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
