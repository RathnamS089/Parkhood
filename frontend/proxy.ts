import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Driver screens that need a session. Browsing (/, /explore, /parking/*, /help) stays public.
const DRIVER_PROTECTED = ["/bookings", "/checkout", "/saved", "/notifications", "/profile", "/settings", "/vehicles", "/onboarding"];
const PROTECTED = [...DRIVER_PROTECTED, "/host", "/admin"];
// Mock mode gates host mode and the admin space by the mock session too; the roles are checked in the page.
const MOCK_PROTECTED = [...DRIVER_PROTECTED, "/host", "/admin"];
const matches = (list: string[], path: string) => list.some((p) => path === p || path.startsWith(`${p}/`));

function toLogin(request: NextRequest) {
  const login = request.nextUrl.clone();
  login.pathname = "/login";
  login.search = `?next=${encodeURIComponent(request.nextUrl.pathname + request.nextUrl.search)}`;
  return NextResponse.redirect(login);
}

/**
 * Refreshes the Supabase session cookie on every navigation and redirects
 * signed-out visitors away from app pages. Authorisation is still enforced
 * again in each page / API route and by RLS; this is only the first gate.
 */
export async function proxy(request: NextRequest) {
  // Mock mode (NEXT_PUBLIC_APP_MODE != "shared"): the mock auth adapter sets a
  // cookie. It only decides which screens render; mock data never leaves the browser.
  if (process.env.NEXT_PUBLIC_APP_MODE !== "shared") {
    if (matches(MOCK_PROTECTED, request.nextUrl.pathname) && !request.cookies.has("pf_mock_session")) return toLogin(request);
    return NextResponse.next();
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers ?? {}).forEach(([k, v]) => response.headers.set(k, v));
      },
    },
  });

  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);
  const path = request.nextUrl.pathname;

  if (!signedIn && matches(PROTECTED, path)) return toLogin(request);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icons/|manifest.webmanifest|sw.js|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)"],
};
