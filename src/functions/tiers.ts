import { createServerFn } from "@tanstack/react-start";
import { staffOnly } from "@/functions/guards";
import type { TierInput } from "@/lib/tiers";

export const listTiersFn = createServerFn({ method: "GET" })
  .middleware([staffOnly])
  .handler(async () => {
    const { listTiersFn: run } = await import("@/server/tiers");
    return run();
  });

export const saveTierFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: { id: string | null; tier: TierInput }) => input)
  .handler(async ({ data }) => {
    const { saveTierFn: run } = await import("@/server/tiers");
    return run({ data });
  });
