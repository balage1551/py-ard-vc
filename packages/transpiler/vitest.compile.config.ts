import { defineConfig } from "vitest/config";

/** Integration tests that run arduino-cli: `npm run test:compile` (slow; needs arduino-cli + arduino:avr). */
export default defineConfig({
  test: {
    include: ["test-compile/**/*.test.ts"],
    testTimeout: 180_000,
  },
});
