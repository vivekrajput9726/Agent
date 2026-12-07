import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.dirname(new URL(import.meta.url).pathname) } },
  test: { environment: "node", include: ["tests/**/*.test.ts"], testTimeout: 30000 },
});
