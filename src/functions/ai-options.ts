import { createServerFn } from "@tanstack/react-start";
import { staffOnly } from "@/functions/guards";
import type { AiOptionInput } from "@/lib/ai-options";

export const listAiOptionsFn = createServerFn({ method: "GET" })
  .middleware([staffOnly])
  .handler(async () => {
    const { listAiOptions } = await import("@/server/ai-options");
    return listAiOptions(false);
  });

export const saveAiOptionFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: { id: string | null; option: AiOptionInput }) => input)
  .handler(async ({ data }) => {
    const { saveAiOptionFn: run } = await import("@/server/ai-options");
    return run({ data });
  });
