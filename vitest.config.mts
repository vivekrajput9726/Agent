import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.dirname(new URL(import.meta.url).pathname),
      // "server-only" throws outside a React Server Components build; tests run plain Node.
      "server-only": path.join(path.dirname(new URL(import.meta.url).pathname), "tests/stubs/server-only.ts"),
    },
  },
  test: { environment: "node", include: ["tests/**/*.test.ts"], testTimeout: 30000 },
});
