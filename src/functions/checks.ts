import { createServerFn } from "@tanstack/react-start";
import { staffOnly } from "@/functions/guards";
import type { SetRequirementBriefInput, VerifyRequirementInput } from "@/server/checks";

export type { SetRequirementBriefInput, VerifyRequirementInput };

/**
 * Client-safe wrappers. The implementation lives in src/server/checks.ts and is
 * loaded inside the handler only, so no server code reaches the browser bundle.
 */
export const verifyRequirementFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: VerifyRequirementInput) => input)
  .handler(async ({ data }) => {
    const { verifyRequirementFn: run } = await import("@/server/checks");
    return run({ data });
  });

export const setRequirementBriefFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: SetRequirementBriefInput) => input)
  .handler(async ({ data }) => {
    const { setRequirementBriefFn: run } = await import("@/server/checks");
    return run({ data });
  });

export const getAdminBoardDataFn = createServerFn({ method: "GET" })
  .middleware([staffOnly])
  .handler(async () => {
    const { getAdminBoardDataFn: run } = await import("@/server/checks");
    return run();
  });
