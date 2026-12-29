// Separate from vite.config.ts on purpose: the tests cover plain logic, so they
// don't need the app's server, Cloudflare or Tailwind plugins.
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
