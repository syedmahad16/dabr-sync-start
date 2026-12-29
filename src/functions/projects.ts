import { createServerFn } from "@tanstack/react-start";
import { staffOnly } from "@/functions/guards";
import type { SaveDraftInput } from "@/server/drafts";
import type {
  CreateProjectFromFactsInput,
  ProjectIdsInput,
  SubmitRequirementInput,
} from "@/server/projects";

export type { CreateProjectFromFactsInput, ProjectIdsInput, SubmitRequirementInput };

/**
 * Client-safe wrappers. The implementation lives in src/server/projects.ts and
 * is loaded inside the handler only, so no server code reaches the browser.
 */
export const createProjectAndGenerateRequirementsFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: CreateProjectFromFactsInput) => input)
  .handler(async ({ data }) => {
    const { createProjectAndGenerateRequirementsFn: run } = await import("@/server/projects");
    return run({ data });
  });

export const getProjectPortalDataFn = createServerFn({ method: "GET" })
  .validator((projectId: string) => projectId)
  .handler(async ({ data }) => {
    const { requireProjectAccess } = await import("@/server/auth");
    const user = await requireProjectAccess(data);
    const { getProjectPortalDataFn: run } = await import("@/server/projects");
    return run({ data, userId: user.id });
  });

export const getProjectDetailFn = createServerFn({ method: "GET" })
  .middleware([staffOnly])
  .validator((projectId: string) => projectId)
  .handler(async ({ data }) => {
    const { getProjectDetailFn: run } = await import("@/server/projects");
    return run({ data });
  });

export const submitRequirementFn = createServerFn({ method: "POST" })
  .validator((input: SubmitRequirementInput) => input)
  .handler(async ({ data }) => {
    const { requireProjectAccess } = await import("@/server/auth");
    const user = await requireProjectAccess(data.projectId);
    const { submitRequirementFn: run } = await import("@/server/projects");
    return run({ data, userId: user.id });
  });

export const saveDraftFn = createServerFn({ method: "POST" })
  .validator((input: SaveDraftInput) => input)
  .handler(async ({ data }) => {
    const { requireProjectAccess } = await import("@/server/auth");
    const user = await requireProjectAccess(data.projectId);
    const { saveDraftFn: run } = await import("@/server/drafts");
    return run({ data, userId: user.id });
  });

export const archiveProjectsFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: ProjectIdsInput) => input)
  .handler(async ({ data }) => {
    const { archiveProjectsFn: run } = await import("@/server/projects");
    return run({ data });
  });

export const restoreProjectsFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: ProjectIdsInput) => input)
  .handler(async ({ data }) => {
    const { restoreProjectsFn: run } = await import("@/server/projects");
    return run({ data });
  });
