import Link from "next/link";
import { AppLogo } from "@/components/driver/brand";
import { AccountRoot } from "@/components/driver/account-root";

/** Sign-in, registration, password reset and onboarding: a calm single column on the app theme. */
export default function AccountLayout({ children }: LayoutProps<"/">) {
  return (
    <AccountRoot>
      <header className="mx-auto flex w-full max-w-md items-center justify-between px-5 pt-6">
        <AppLogo />
        <Link href="/help" className="text-sm text-muted-foreground hover:text-foreground">Help</Link>
      </header>
      <main id="main" className="mx-auto w-full max-w-md flex-1 px-5 py-8">{children}</main>
    </AccountRoot>
  );
}
