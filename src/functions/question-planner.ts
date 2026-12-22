import { createServerFn } from "@tanstack/react-start";
import type { PlanQuestionsInput, PlanQuestionsResult } from "@/server/question-planner";

export type { PlanQuestionsInput, PlanQuestionsResult };

/**
 * Client-safe wrapper. The implementation lives in src/server/question-planner.ts
 * and is loaded inside the handler only.
 */
export const planQuestionsFn = createServerFn({ method: "POST" })
  .validator((input: PlanQuestionsInput) => input)
  .handler(async ({ data }): Promise<PlanQuestionsResult> => {
    const { planQuestionsFn: run } = await import("@/server/question-planner");
    return run({ data });
  });
