import Image from "next/image";
import Link from "next/link";
import { cookies } from "next/headers";
import { getSession } from "@backend/lib/auth";
import { APP_MODE, MOCK_SESSION_COOKIE, isMockMode } from "@shared/driver/config";
import { DriverRoot } from "@/components/driver/driver-root";
import { HomeScreen } from "@/components/driver/screens/home";
import { AppLogo } from "@/components/driver/brand";
import { MockBadge } from "@/components/driver/ui";
import { buttonVariants } from "@/components/driver/button-variants";
import { FeaturedSpaces } from "@/components/marketing/landing/featured-spaces";
import { LandingSearch } from "@/components/marketing/landing/landing-search";
import { cn } from "@/lib/utils";

const STEPS = [
  { title: "Search", body: "Spaces are sorted by the walk from where you're going." },
  { title: "Book", body: "Pick your hours. We check your car fits before you book." },
  { title: "Park", body: "Get the address and entry steps, check in at the gate and pay the owner in cash." },
];

/** Price pins over the hero picture, roughly where the listings in that view sit. */
const PINS = [
  { left: "47%", top: "44%", label: "₹60", on: true },
  { left: "22%", top: "30%", label: "₹40" },
  { left: "72%", top: "26%", label: "₹50" },
  { left: "64%", top: "68%", label: "₹35" },
];

export default async function LandingPage() {
  // Signed-in drivers get the app's home screen at "/"; visitors get the landing page.
  const session = APP_MODE === "shared" ? await getSession() : (await cookies()).has(MOCK_SESSION_COOKIE) ? { mock: true } : null;
  if (session) return <DriverRoot><HomeScreen /></DriverRoot>;
  const host = "/register?next=/host";

  return (
    <div className="pf-app flex min-h-dvh flex-col">
      <header className="sticky top-0 z-50 border-b border-border bg-background/85 backdrop-blur-xl backdrop-saturate-150">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center gap-4 px-5 sm:px-8">
          <AppLogo />
          {isMockMode && <MockBadge className="hidden sm:inline-flex" />}
          <nav aria-label="Account" className="ml-auto flex items-center gap-1">
            <Link href={host} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "hidden sm:inline-flex")}>List your space</Link>
            <Link href="/login" className={buttonVariants({ variant: "ghost", size: "sm" })}>Sign in</Link>
            <Link href="/register" className={buttonVariants({ size: "sm" })}>Sign up</Link>
          </nav>
        </div>
      </header>

      <main id="main" className="flex-1">
        {/* Hero: the search is the first thing you can do. */}
        <section className="mx-auto grid max-w-[1200px] items-center gap-12 px-5 pb-20 pt-12 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-16 lg:pb-28 lg:pt-20">
          <div>
            <h1 className="pf-rise text-[clamp(2.5rem,5.4vw,4.25rem)] font-bold leading-[1.04] tracking-[-0.035em]">
              Park near where you&rsquo;re going.
            </h1>
            <p className="pf-rise mt-5 max-w-md text-[19px] leading-snug text-muted-foreground [animation-delay:80ms]">
              Private driveways and basements across Bengaluru, by the hour.
            </p>
            <div className="pf-rise mt-9 max-w-xl [animation-delay:160ms]">
              <LandingSearch />
            </div>
          </div>
          <figure className="pf-rise relative [animation-delay:240ms]" aria-label="Spaces on a map of Jayanagar">
            <div className="relative overflow-hidden rounded-[28px] bg-muted">
              <Image src="/demo/places/l3-area.jpg" alt="" width={1120} height={700} priority sizes="(min-width: 1024px) 600px, 100vw" className="h-auto w-full" />
              {PINS.map((p) => (
                <span key={p.label} aria-hidden style={{ left: p.left, top: p.top }}
                  className={cn("absolute -translate-x-1/2 -translate-y-full rounded-full px-3 py-1.5 text-[14px] font-semibold shadow-[0_4px_14px_rgb(0_0_0/0.22)]",
                    p.on ? "scale-110 bg-accent text-accent-foreground" : "bg-[#1d1d1f] text-white")}>
                  {p.label}
                </span>
              ))}
            </div>
          </figure>
        </section>

        {/* Real spaces from the listings */}
        <section className="mx-auto max-w-[1200px] px-5 pb-24 sm:px-8">
          <div className="mb-8 flex items-baseline justify-between gap-4">
            <h2 className="text-[clamp(1.75rem,3vw,2.25rem)] font-bold tracking-[-0.025em]">Spaces near JP Nagar</h2>
            <Link href="/explore" className="shrink-0 text-[17px] font-medium text-accent-text hover:underline">See all</Link>
          </div>
          <FeaturedSpaces />
        </section>

        {/* How it works: a real sequence, so it's numbered. */}
        <section className="border-y border-border bg-field/60">
          <ol className="mx-auto grid max-w-[1200px] gap-10 px-5 py-16 sm:px-8 md:grid-cols-3 md:gap-12 lg:py-20">
            {STEPS.map((s, i) => (
              <li key={s.title}>
                <span className="text-[15px] font-semibold tabular-nums text-muted-foreground">{i + 1}</span>
                <h3 className="mt-2 text-[22px] font-bold tracking-[-0.02em]">{s.title}</h3>
                <p className="mt-1.5 max-w-xs text-[17px] leading-snug text-muted-foreground">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Hosting */}
        <section className="mx-auto max-w-[1200px] px-5 py-24 sm:px-8">
          <div className="grid items-center gap-10 overflow-hidden rounded-[28px] bg-[#1d1d1f] p-8 text-white sm:p-12 lg:grid-cols-2 lg:gap-14 lg:p-14 dark:bg-[#161617]">
            <div>
              <h2 className="text-[clamp(1.9rem,3.4vw,2.75rem)] font-bold leading-[1.08] tracking-[-0.03em]">Earn from your empty driveway.</h2>
              <p className="mt-4 max-w-md text-[17px] leading-snug text-white/70">Choose the hours it&rsquo;s free. Drivers book ahead and pay you in cash when they arrive, and your address goes only to them.</p>
              <Link href={host} className={cn(buttonVariants({ size: "lg" }), "mt-8 bg-white text-[#1d1d1f] hover:bg-white/90")}>List your space</Link>
            </div>
            <div className="overflow-hidden rounded-2xl">
              <Image src="/demo/places/l12-area.jpg" alt="" width={1120} height={700} sizes="(min-width: 1024px) 520px, 100vw" className="h-auto w-full" />
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-4 px-5 py-8 text-[13px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <span>© {new Date().getFullYear()} ParkFee · Bengaluru</span>
          <nav aria-label="Legal">
            <ul className="flex flex-wrap gap-x-6 gap-y-2">
              <li><Link href="/help" className="hover:text-foreground">Help</Link></li>
              <li><Link href="/legal/terms" className="hover:text-foreground">Terms</Link></li>
              <li><Link href="/legal/privacy" className="hover:text-foreground">Privacy</Link></li>
              <li><Link href="/legal/cancellation" className="hover:text-foreground">Cancellation policy</Link></li>
            </ul>
          </nav>
        </div>
      </footer>
    </div>
  );
}
