import { createServerFn } from "@tanstack/react-start";
import { staffOnly } from "@/functions/guards";
import type { GuideInput } from "@/lib/access-guides";

export const listGuidesFn = createServerFn({ method: "GET" })
  .middleware([staffOnly])
  .handler(async () => {
    const { listGuides } = await import("@/server/access-guides");
    return listGuides(false);
  });

export const saveGuideFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: { id: string | null; guide: GuideInput }) => input)
  .handler(async ({ data }) => {
    const { saveGuideFn: run } = await import("@/server/access-guides");
    return run({ data });
  });

export const setPaymentLinkFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: { clientId: string; url: string }) => input)
  .handler(async ({ data }) => {
    const { setPaymentLinkFn: run } = await import("@/server/access-guides");
    return run({ data });
  });
