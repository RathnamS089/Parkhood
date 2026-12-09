"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { useSession } from "@/driver/hooks/session";
import { Skeleton } from "./ui";

/**
 * Client-side gate for driver-only screens. It only decides what to render:
 * the route proxy gates first, and the backend authorises every request with
 * the session token, so nothing here is trusted as proof of a role.
 */
export function AuthGuard({ children, allowNotOnboarded = false }: { children: React.ReactNode; allowNotOnboarded?: boolean }) {
  const { session, loading } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const needsOnboarding = Boolean(session && !session.user.onboarded_at && !allowNotOnboarded);
  useEffect(() => {
    if (loading) return;
    const here = pathname + (search.size ? `?${search}` : "");
    if (!session) router.replace(`/login?next=${encodeURIComponent(here)}`);
    else if (needsOnboarding) router.replace(`/onboarding?next=${encodeURIComponent(here)}`);
  }, [loading, session, needsOnboarding, pathname, search, router]);
  if (loading || !session || needsOnboarding) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 px-4 pt-6" aria-busy="true" aria-label="Loading">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-28 w-full" />
      </div>
    );
  }
  return <>{children}</>;
}
