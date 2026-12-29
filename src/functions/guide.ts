import { createServerFn } from "@tanstack/react-start";
import { staffOnly } from "@/functions/guards";
import type {
  AdminGuideChatInput,
  GuideChange,
  GuideContext,
  GuideMessage,
  GuideProposal,
  GuideSources,
  SwitchScanItem,
} from "@/server/guide";

export type {
  AdminGuideChatInput,
  GuideChange,
  GuideContext,
  GuideMessage,
  GuideProposal,
  GuideSources,
  SwitchScanItem,
};

/**
 * Client-safe wrappers. The implementation lives in src/server/guide.ts and is
 * loaded inside the handler only.
 */
export const scanSwitchesFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: { sources: GuideSources }) => input)
  .handler(async ({ data }): Promise<{ items: SwitchScanItem[] }> => {
    const { scanSwitchesFn: run } = await import("@/server/guide");
    return run({ data });
  });

export const adminGuideChatFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: AdminGuideChatInput) => input)
  .handler(async ({ data }) => {
    const { adminGuideChatFn: run } = await import("@/server/guide");
    return run({ data });
  });
