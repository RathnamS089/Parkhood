import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@backend": path.resolve(__dirname, "backend"),
      "@shared": path.resolve(__dirname, "shared"),
      "@": path.resolve(__dirname, "frontend"),
      "server-only": path.resolve(__dirname, "backend/tests/stubs/server-only.ts"),
    },
  },
  test: { include: ["{frontend,backend,shared}/tests/**/*.test.{ts,tsx}"], testTimeout: 20000 },
});
