import { existsSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

// This Next.js app lives in frontend/ and also compiles ../backend (route
// handler logic) and ../shared, so Turbopack's root is the repo root.
const repoRoot = path.join(__dirname, "..");

// Next reads .env files from frontend/ now. Point out a leftover root file
// instead of silently booting in mock mode without its settings.
for (const f of [".env", ".env.local", ".env.development.local", ".env.production.local"]) {
  if (existsSync(path.join(repoRoot, f)) && !existsSync(path.join(__dirname, f))) {
    console.warn(`[parkfee] Found ${f} in the repo root. Env files now live in frontend/: move it with \`mv ${f} frontend/${f}\`.`);
  }
}

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), geolocation=(self), microphone=()" },
];

const nextConfig: NextConfig = {
  // Cache Components is off: almost every page here is per-user and reads the
  // auth cookie, so classic dynamic rendering is simpler and safer.
  cacheComponents: false,
  // The build type-checks the app only. Tests use the repo root's dev tools
  // (vitest, Playwright, pg), which Vercel doesn't install when its Root
  // Directory is frontend/; `npm run typecheck` still checks them.
  typescript: { tsconfigPath: "tsconfig.build.json" },
  turbopack: {
    root: repoRoot,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  images: {
    remotePatterns: [{ protocol: "https", hostname: "*.supabase.co" }],
  },
  async redirects() {
    return [
      { source: "/spaces/:id", destination: "/parking/:id", permanent: true },
      { source: "/signup", destination: "/register", permanent: true },
      // The older host pages, now screens of the host workspace.
      { source: "/host/calendar", destination: "/host/schedule", permanent: false },
      { source: "/host/listings", destination: "/host/parking", permanent: false },
      { source: "/host/listings/new", destination: "/host/parking/new", permanent: false },
      { source: "/host/listings/:id", destination: "/host/parking/:id", permanent: false },
      { source: "/host/earnings", destination: "/host/revenue", permanent: false },
      { source: "/host/start", destination: "/host", permanent: false },
      { source: "/host/dashboard", destination: "/host", permanent: false },
    ];
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }, { key: "Service-Worker-Allowed", value: "/" }] },
    ];
  },
};

export default nextConfig;
