import { z } from "zod";

export interface AccessGuide {
  id: string;
  step: string;
  provider: string;
  link: string | null;
  instructions: string[];
  source_url: string | null;
  checked_on: string | null;
  active: boolean;
}

/** Steps that can have a guide for each provider. */
export const GUIDE_STEPS: Record<string, string> = {
  "domain.access": "Domain or DNS access",
  "web.current_site_access": "Website access",
  "voice.telecom_access": "Phone provider access",
  "booking.access": "Booking system access",
};

export const SOMEONE_ELSE = "Someone else manages it";
export const DONT_KNOW = "I don't know";

const link = z
  .string()
  .trim()
  .max(1000)
  .nullish()
  .transform((v) => v || null)
  .refine((v) => !v || /^https:\/\/\S+$/i.test(v), "Links must start with https://");

export const guideSchema = z.object({
  step: z.string().refine((s) => s in GUIDE_STEPS, "Choose a step."),
  provider: z
    .string()
    .trim()
    .min(1, "Name the provider.")
    .max(80)
    .refine((p) => p !== SOMEONE_ELSE && p !== DONT_KNOW, "That choice is always offered."),
  link,
  instructions: z.array(z.string().trim().min(1).max(600)).min(1, "Add at least one step.").max(15),
  source_url: link,
  checked_on: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  active: z.boolean(),
});
export type GuideInput = z.input<typeof guideSchema>;
