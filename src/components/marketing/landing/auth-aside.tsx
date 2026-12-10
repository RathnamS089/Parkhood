import Image from "next/image";
import { Car, Lock, ReceiptText } from "lucide-react";

const POINTS = [
  { icon: Car, text: "Only spaces your vehicle fits" },
  { icon: ReceiptText, text: "The full price before you pay" },
  { icon: Lock, text: "The exact address once you've booked" },
];

/** The dark panel beside the sign-in and sign-up forms on wide screens. */
export function AuthAside() {
  return (
    <aside className="pf-land relative hidden overflow-hidden lg:flex lg:flex-col" aria-label="About ParkFee">
      <div aria-hidden className="pf-land-glow absolute inset-0" />
      <div className="relative px-14 pt-16 xl:px-20">
        <p className="text-[15px] font-medium text-[var(--l-accent-text)]">Private parking in Bengaluru</p>
        <h2 className="mt-4 max-w-md text-[44px] font-semibold leading-[1.04] tracking-[-0.035em]">
          Your spot, booked <span className="pf-em text-[1.08em]">before</span> you leave home.
        </h2>
        <ul className="mt-8 space-y-3.5">
          {POINTS.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-center gap-3 text-[15px] text-[var(--l-text-2)]">
              <span aria-hidden className="grid size-8 place-items-center rounded-lg bg-white/[0.06] text-[var(--l-text)] ring-1 ring-white/10"><Icon className="size-4" /></span>
              {text}
            </li>
          ))}
        </ul>
      </div>
      <div className="relative mt-12 flex-1">
        <div className="pf-shot absolute left-14 top-0 w-[1100px] xl:left-20">
          <Image src="/landing/app-explore.webp" alt="" width={2400} height={1500} sizes="1100px" className="h-auto w-full" priority />
        </div>
      </div>
    </aside>
  );
}
