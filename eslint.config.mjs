import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Layer boundaries: frontend/ may use backend/ (route files, server components)
// and shared/; backend/ may use shared/ only; shared/ imports neither.
// Tests may cross layers.
const noFrontend = { regex: "^@/", message: "backend/ and shared/ must not import frontend code (@/...). Move what both sides need into shared/." };
const noBackend = { regex: "^@backend/", message: "shared/ must not import backend code. It is bundled into the browser too." };

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  { rules: { "react/no-unescaped-entities": "off" } },
  // The Next.js app is in frontend/ (the owner app has its own folder).
  { settings: { next: { rootDir: ["frontend/", "apps/parkfee-owner/"] } } },
  {
    files: ["backend/**/*.{ts,tsx}"],
    ignores: ["backend/tests/**"],
    rules: { "no-restricted-imports": ["error", { patterns: [noFrontend] }] },
  },
  {
    files: ["shared/**/*.{ts,tsx}"],
    ignores: ["shared/tests/**"],
    rules: { "no-restricted-imports": ["error", { patterns: [noFrontend, noBackend] }] },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "frontend/{.next,out,build}/**",
    "frontend/next-env.d.ts",
    "apps/parkfee-owner/{.next,playwright-report,test-results}/**",
    "apps/parkfee-owner/public/vendor/**",
    "apps/parkfee-owner/next-env.d.ts",
    // Vendored Liquid Glass kit (MIT, bilalgursen/liquid-glass): copied verbatim, never edited.
    "frontend/components/liquid-glass/**",
    // Impeccable design skill (Apache-2.0, pbakaus/impeccable): copied verbatim, never edited.
    ".claude/**",
  ]),
]);

export default eslintConfig;
