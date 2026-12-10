import type { Config } from "tailwindcss";

export default {
  content: ["./app/**/*.{ts,tsx}", "./components/owner/**/*.{ts,tsx}"],
  theme: { extend: {} },
  corePlugins: { preflight: false },
} satisfies Config;
