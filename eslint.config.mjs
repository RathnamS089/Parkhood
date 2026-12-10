import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  { rules: { "react/no-unescaped-entities": "off" } },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "apps/parkfee-owner/{.next,playwright-report,test-results}/**",
    "apps/parkfee-owner/public/vendor/**",
    "apps/parkfee-owner/next-env.d.ts",
    // Vendored Liquid Glass kit (MIT, bilalgursen/liquid-glass): copied verbatim, never edited.
    "src/components/liquid-glass/**",
    // MapLibre web worker, copied from node_modules by scripts/copy-maplibre-worker.mjs.
    "public/vendor/**",
    // Impeccable design skill (Apache-2.0, pbakaus/impeccable): copied verbatim, never edited.
    ".claude/**",
  ]),
]);

export default eslintConfig;
