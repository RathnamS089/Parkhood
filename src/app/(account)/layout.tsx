import Link from "next/link";
import { AppLogo } from "@/components/driver/brand";
import { AccountRoot } from "@/components/driver/account-root";

/** Sign-in, registration, password reset and onboarding: one centred column, nothing else. */
export default function AccountLayout({ children }: LayoutProps<"/">) {
  return (
    <AccountRoot>
      <header className="flex h-16 w-full items-center justify-between px-5 sm:px-8">
        <AppLogo />
        <Link href="/help" className="rounded-full px-3 py-1.5 text-[15px] font-medium text-muted-foreground transition-colors hover:bg-field hover:text-foreground">Help</Link>
      </header>
      <main id="main" className="pf-screen-in mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center px-5 pb-16 pt-6">{children}</main>
      <footer className="flex flex-wrap justify-center gap-x-6 gap-y-1 px-5 pb-6 text-[13px] text-muted-foreground">
        <span>© {new Date().getFullYear()} ParkFee</span>
        <Link href="/legal/terms" className="hover:text-foreground">Terms</Link>
        <Link href="/legal/privacy" className="hover:text-foreground">Privacy</Link>
      </footer>
    </AccountRoot>
  );
}
