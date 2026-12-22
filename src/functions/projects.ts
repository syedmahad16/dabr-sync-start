import { createServerFn } from "@tanstack/react-start";
import type {
  CreateProjectFromFactsInput,
  DeleteProjectsInput,
  SubmitRequirementInput,
} from "@/server/projects";

export type { CreateProjectFromFactsInput, DeleteProjectsInput, SubmitRequirementInput };

/**
 * Client-safe wrappers. The implementation lives in src/server/projects.ts and
 * is loaded inside the handler only, so no server code reaches the browser.
 */
export const createProjectAndGenerateRequirementsFn = createServerFn({ method: "POST" })
  .validator((input: CreateProjectFromFactsInput) => input)
  .handler(async ({ data }) => {
    const { createProjectAndGenerateRequirementsFn: run } = await import("@/server/projects");
    return run({ data });
  });

export const getProjectPortalDataFn = createServerFn({ method: "GET" })
  .validator((projectId: string) => projectId)
  .handler(async ({ data }) => {
    const { getProjectPortalDataFn: run } = await import("@/server/projects");
    return run({ data });
  });

export const getProjectDetailFn = createServerFn({ method: "GET" })
  .validator((projectId: string) => projectId)
  .handler(async ({ data }) => {
    const { getProjectDetailFn: run } = await import("@/server/projects");
    return run({ data });
  });

export const submitRequirementFn = createServerFn({ method: "POST" })
  .validator((input: SubmitRequirementInput) => input)
  .handler(async ({ data }) => {
    const { submitRequirementFn: run } = await import("@/server/projects");
    return run({ data });
  });

export const deleteProjectsFn = createServerFn({ method: "POST" })
  .validator((input: DeleteProjectsInput) => input)
  .handler(async ({ data }) => {
    const { deleteProjectsFn: run } = await import("@/server/projects");
    return run({ data });
  });
