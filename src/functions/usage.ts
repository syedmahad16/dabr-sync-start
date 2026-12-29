import { createServerFn } from "@tanstack/react-start";
import { staffOnly } from "@/functions/guards";

/**
 * Client-safe wrappers. The implementation lives in src/server/usage.ts and is
 * loaded inside the handler only.
 */
export const getAiUsageFn = createServerFn({ method: "GET" })
  .middleware([staffOnly])
  .handler(async () => {
    const { getAiUsageFn: run } = await import("@/server/usage");
    return run();
  });

export const checkGroqLimitsFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .handler(async () => {
    const { checkGroqLimitsFn: run } = await import("@/server/usage");
    return run();
  });
