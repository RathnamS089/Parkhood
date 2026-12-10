import Link from "next/link";
import { AppLogo } from "@/components/driver/brand";
import { AccountRoot } from "@/components/driver/account-root";
import { AuthAside } from "@/components/marketing/landing/auth-aside";

/**
 * Sign-in, registration, password reset and onboarding. One calm column for the
 * form; on wide screens a dark panel beside it says what the account is for.
 */
export default function AccountLayout({ children }: LayoutProps<"/">) {
  return (
    <AccountRoot>
      <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="flex min-h-dvh flex-col">
          <header className="flex w-full items-center justify-between px-6 pt-6 sm:px-10">
            <AppLogo />
            <Link href="/help" className="rounded-lg px-2 py-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">Help</Link>
          </header>
          <main id="main" className="mx-auto flex w-full max-w-[420px] flex-1 flex-col justify-center px-6 py-12">{children}</main>
          <footer className="flex flex-wrap gap-x-5 gap-y-1 px-6 pb-6 text-[13px] text-muted-foreground sm:px-10">
            <span>© {new Date().getFullYear()} ParkFee</span>
            <Link href="/legal/terms" className="hover:text-foreground">Terms</Link>
            <Link href="/legal/privacy" className="hover:text-foreground">Privacy</Link>
          </footer>
        </div>
        <AuthAside />
      </div>
    </AccountRoot>
  );
}
