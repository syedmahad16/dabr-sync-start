import { createServerFn } from "@tanstack/react-start";

/**
 * Client-safe wrappers. The implementation lives in src/server/usage.ts and is
 * loaded inside the handler only.
 */
export const getAiUsageFn = createServerFn({ method: "GET" }).handler(async () => {
  const { getAiUsageFn: run } = await import("@/server/usage");
  return run();
});

export const checkGroqLimitsFn = createServerFn({ method: "POST" }).handler(async () => {
  const { checkGroqLimitsFn: run } = await import("@/server/usage");
  return run();
});
