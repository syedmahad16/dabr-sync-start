import { createServerFn } from "@tanstack/react-start";
import type { ClientHelpChatInput } from "@/server/client-help";

export type { ClientHelpChatInput };

/**
 * Client-safe wrapper. The implementation lives in src/server/client-help.ts and
 * is loaded inside the handler only.
 */
export const clientHelpChatFn = createServerFn({ method: "POST" })
  .validator((input: ClientHelpChatInput) => input)
  .handler(async ({ data }) => {
    const { requireProjectAccess } = await import("@/server/auth");
    await requireProjectAccess(data.projectId);
    const { clientHelpChatFn: run } = await import("@/server/client-help");
    return run({ data });
  });
