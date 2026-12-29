import { z } from "zod";
import { SELLABLE_MODULES } from "@/lib/domain";
import { RULEBOOK_SWITCHES } from "@/lib/fact-catalog";

/** Clients read these lines, and prices don't belong in the portal. */
const line = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .refine(
    (s) => !/[$€£]\s*\d|\d\s*(dollars|usd)\b/i.test(s),
    "Leave prices out: clients see this.",
  );

const switchKeys = new Set(RULEBOOK_SWITCHES.map((s) => s.key));

export const tierSchema = z.object({
  name: z.string().trim().min(1, "Give the tier a name.").max(80),
  summary: z.string().trim().max(500).default(""),
  modules: z
    .array(z.enum(SELLABLE_MODULES as [string, ...string[]]))
    .transform((m) => SELLABLE_MODULES.filter((x) => m.includes(x)) as string[]),
  switches: z
    .record(z.string(), z.string().trim().max(200))
    .refine((s) => Object.keys(s).every((k) => switchKeys.has(k)), "Unknown rulebook switch.")
    .transform((s) => Object.fromEntries(Object.entries(s).filter(([, v]) => v))),
  deliverables: z.array(line).max(60),
  not_included: z.array(line).max(60),
  active: z.boolean(),
});
export type TierInput = z.input<typeof tierSchema>;
export type TierValue = z.output<typeof tierSchema>;
export interface Tier extends TierValue {
  id: string;
}

/** What was used for one project. Later edits to the tier don't reach it. */
export interface TierSnapshot {
  name: string;
  modules: string[];
  switches: Record<string, string>;
  deliverables: string[];
  not_included: string[];
  /** What staff changed for this client, in plain words. */
  changes: string[];
}

const minus = (a: string[], b: string[]) => a.filter((x) => !b.includes(x));

/** Compares what staff ended up with to the tier they started from. */
export function tierChanges(
  tier: Pick<TierValue, "modules" | "switches" | "deliverables">,
  used: { modules: string[]; switches: Record<string, string>; deliverables: string[] },
  moduleLabel: (key: string) => string = (k) => k,
): string[] {
  const label = new Map(RULEBOOK_SWITCHES.map((s) => [s.key, s.label]));
  const sellable = used.modules.filter((m) => (SELLABLE_MODULES as string[]).includes(m));
  return [
    ...minus(sellable, tier.modules).map((m) => `Added ${moduleLabel(m)}`),
    ...minus(tier.modules, sellable).map((m) => `Removed ${moduleLabel(m)}`),
    ...RULEBOOK_SWITCHES.filter(
      (s) => (tier.switches[s.key] ?? "") !== (used.switches[s.key] ?? ""),
    ).map(
      (s) =>
        `${label.get(s.key)}: ${tier.switches[s.key] || "not set"} → ${used.switches[s.key] || "not set"}`,
    ),
    ...minus(used.deliverables, tier.deliverables).map((d) => `Added "${d}"`),
    ...minus(tier.deliverables, used.deliverables).map((d) => `Removed "${d}"`),
  ];
}
