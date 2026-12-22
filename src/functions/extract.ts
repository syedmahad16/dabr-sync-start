import { createServerFn } from "@tanstack/react-start";
import type {
  AdminChatInput,
  ChunkExtractionInput,
  ChunkExtractionResult,
  ProposedQuestion,
  ProposedQuestionField,
  QuestionProposal,
} from "@/server/extract";

export type {
  AdminChatInput,
  ChunkExtractionInput,
  ChunkExtractionResult,
  ProposedQuestion,
  ProposedQuestionField,
  QuestionProposal,
};

/**
 * Client-safe wrappers. The implementation (AI calls, prompts) lives in
 * src/server/extract.ts and is loaded inside the handler only.
 */
export const extractChunkFn = createServerFn({ method: "POST" })
  .validator((input: ChunkExtractionInput) => input)
  .handler(async ({ data }): Promise<ChunkExtractionResult> => {
    const { extractChunkFn: run } = await import("@/server/extract");
    return run({ data });
  });

export const adminQuestionChatFn = createServerFn({ method: "POST" })
  .validator((input: AdminChatInput) => input)
  .handler(async ({ data }) => {
    const { adminQuestionChatFn: run } = await import("@/server/extract");
    return run({ data });
  });
