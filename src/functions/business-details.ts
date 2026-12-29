import { createServerFn } from "@tanstack/react-start";
import { staffOnly } from "@/functions/guards";
import type {
  ActivityItem,
  ClientRecord,
  LocationRecord,
  SaveDetailInput,
  ServiceRecord,
  StepDetails,
} from "@/server/business-details";

export type {
  ActivityItem,
  ClientRecord,
  LocationRecord,
  SaveDetailInput,
  ServiceRecord,
  StepDetails,
};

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

export const getStepDetailsFn = createServerFn({ method: "GET" })
  .middleware([staffOnly])
  .validator((input: { projectId: string; requirementId: string }) => input)
  .handler(async ({ data }) => {
    const { getStepDetailsFn: run } = await import("@/server/business-details");
    return run({ data });
  });

export const undoChangeFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: { versionId: number; force?: boolean }) => input)
  .handler(async ({ data, context }) => {
    const { undoChangeFn: run } = await import("@/server/business-details");
    return run({ data, actor: context.staff });
  });
