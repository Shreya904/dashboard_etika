import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root,
  test: { environment: "node", include: ["tests/booking/**/*.test.ts"] },
  resolve: { alias: { stripe: path.resolve(root, "test-stubs/stripe.ts") } },
});
