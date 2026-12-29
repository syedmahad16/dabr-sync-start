import { z } from "zod";

export interface AiOption {
  id: string;
  kind: "voice" | "language";
  name: string;
  detail: string;
  sample_url: string | null;
  active: boolean;
}

export const aiOptionSchema = z.object({
  kind: z.enum(["voice", "language"]),
  name: z.string().trim().min(1, "Give it a name.").max(80),
  detail: z.string().trim().max(200).default(""),
  sample_url: z
    .string()
    .trim()
    .max(1000)
    .nullish()
    .transform((v) => v || null)
    .refine((v) => !v || /^https:\/\//i.test(v), "The sample link must start with https://"),
  active: z.boolean(),
});
export type AiOptionInput = z.input<typeof aiOptionSchema>;
