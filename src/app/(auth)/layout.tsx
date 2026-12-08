import { Logo } from "@/components/layout/logo";
import { supabaseConfigured } from "@/lib/env";
import { Notice } from "@/components/ui/misc";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-md items-center px-5 pt-6">
        <Logo />
      </header>
      <main id="main" className="mx-auto w-full max-w-md flex-1 px-5 py-8">
        {!supabaseConfigured && (
          <div className="mb-6">
            <Notice tone="warning" title="Supabase is not configured">
              Copy <code>.env.example</code> to <code>.env.local</code> and add your Supabase URL and anon key. See README, step 2.
            </Notice>
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
