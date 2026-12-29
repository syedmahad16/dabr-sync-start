import { createServerFn } from "@tanstack/react-start";
import { staffOnly } from "@/functions/guards";
import type {
  ActivityItem,
  ClientRecord,
  LocationRecord,
  SaveDetailInput,
  ServiceRecord,
} from "@/server/business-details";

export type { ActivityItem, ClientRecord, LocationRecord, SaveDetailInput, ServiceRecord };

export const getClientRecordFn = createServerFn({ method: "GET" })
  .middleware([staffOnly])
  .validator((input: { clientId: string }) => input)
  .handler(async ({ data }) => {
    const { getClientRecordFn: run } = await import("@/server/business-details");
    return run({ data });
  });

export const saveDetailFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: SaveDetailInput) => input)
  .handler(async ({ data, context }) => {
    const { saveDetailFn: run } = await import("@/server/business-details");
    return run({ data, actor: context.staff });
  });

export const undoChangeFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: { versionId: number; force?: boolean }) => input)
  .handler(async ({ data, context }) => {
    const { undoChangeFn: run } = await import("@/server/business-details");
    return run({ data, actor: context.staff });
  });
