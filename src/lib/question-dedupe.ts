/**
 * Spots client questions that repeat each other or the preset checklist.
 * Used by the question planner and, as a last check, when an onboarding is
 * generated, so a repeat can't reach the client from any source (first read,
 * plan, assistant or a manual add).
 */
import type { RequirementField } from "@/lib/requirement-content";
import { getRequirementContent } from "@/lib/requirement-content";

/** The parts of a question the checks look at. */
export interface QuestionLike {
  title: string;
  fields?: RequirementField[];
}

export interface CoveredRequirement {
  title: string;
  module: string;
  owner: "client" | "internal";
  fields: string[];
  /** Other words for the same thing (requirement-content "covers"). */
  covers?: string[];
  gate?: string;
}

export function fieldLabels(fields: RequirementField[] | undefined): string[] {
  return (fields ?? []).flatMap((f) =>
    f.inputType === "group" && f.subfields?.length
      ? f.subfields.map((s) => `${f.itemLabel ?? f.label}: ${s.label}`)
      : [f.label],
  );
}

const STOP = new Set(
  "a an and are as at be by can config configuration detail details do does for from have how i if in info information is it its me my of on or our please policy policies provide question questions requirement requirements rule rules setup share should that the this to we what when where which who will with would you your".split(
    " ",
  ),
);
export function tokens(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      // "sub-account", "sub account" and "subaccount" are the same word.
      .replace(/\bsub[\s\u2010-\u2015-]+account/g, "subaccount")
      .replace(/[^a-z0-9 ]+/g, " ")
      .split(/\s+/)
      .map((w) => w.replace(/s$/, ""))
      .filter((w) => w.length > 1 && !STOP.has(w)),
  );
}
export function similarity(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const w of a) if (b.has(w)) inter++;
  return inter / (a.size + b.size - inter);
}
/** Share of a's words that also appear in b. */
export function containment(a: Set<string>, b: Set<string>): number {
  if (!a.size) return 0;
  let inter = 0;
  for (const w of a) if (b.has(w)) inter++;
  return inter / a.size;
}

/** True when a question asks for what a preset requirement already asks for. */
export function isCoveredByPreset(q: QuestionLike, covered: CoveredRequirement[]): boolean {
  return Boolean(coveringPreset(q, covered));
}

/** The preset requirement that already asks what this question asks, if any. */
export function coveringPreset(
  q: QuestionLike,
  covered: CoveredRequirement[],
): CoveredRequirement | undefined {
  const qTitle = tokens(q.title);
  const qFields = tokens(fieldLabels(q.fields).join(" "));
  const qAll = tokens(`${q.title} ${fieldLabels(q.fields).join(" ")}`);
  return covered.find((c) => {
    // DABR-side items (e.g. "Publish Privacy and Terms pages" when DABR builds the
    // site) only remove a question through their explicit "covers" phrases.
    const internal = c.owner !== "client";
    const cTitle = tokens(c.title);
    const cAll = tokens(`${c.title} ${c.fields.join(" ")}`);
    if (!internal && similarity(qTitle, cTitle) >= 0.55) return true;
    // A question whose title or fields match one of the preset's "covers" phrases.
    for (const phrase of c.covers ?? []) {
      const p = tokens(phrase);
      if (
        p.size &&
        ((containment(p, qTitle) === 1 &&
          containment(qTitle, tokens(`${phrase} ${c.title} ${c.fields.join(" ")}`)) >= 0.4) ||
          (containment(p, qAll) === 1 && containment(qTitle, cAll) >= 0.4))
      )
        return true;
    }
    if (internal || !c.fields.length || !qFields.size) return false;
    return containment(qFields, cAll) >= 0.65 && containment(qTitle, cAll) >= 0.4;
  });
}

/** Merges near-duplicate questions, keeping the one with more answer boxes. */
export function dedupeQuestions<Q extends QuestionLike>(qs: Q[]): Q[] {
  const kept: Array<{ q: Q; title: Set<string>; all: Set<string> }> = [];
  const size = (q: QuestionLike) => fieldLabels(q.fields).length;
  for (const q of qs) {
    const title = tokens(q.title);
    const all = tokens(`${q.title} ${fieldLabels(q.fields).join(" ")}`);
    const dup = kept.find(
      (k) =>
        similarity(k.title, title) >= 0.65 ||
        similarity(k.all, all) >= 0.55 ||
        containment(k.title, title) >= 0.75 ||
        containment(title, k.title) >= 0.75,
    );
    if (!dup) kept.push({ q, title, all });
    else if (size(q) > size(dup.q)) Object.assign(dup, { q, title, all });
  }
  return kept.map((k) => k.q);
}

/** The checklist entries for generated rulebook requirements. */
export function coveredFromRequirements(
  reqs: Array<{
    template_key: string | null;
    title: string;
    module: string;
    owner: string;
    gate?: string;
    type?: string;
  }>,
): CoveredRequirement[] {
  return reqs
    .filter((r) => r.template_key)
    .map((r) => {
      const c = getRequirementContent(r.template_key, { type: r.type });
      return {
        title: r.title,
        module: r.module,
        owner: r.owner === "client" ? "client" : "internal",
        gate: r.gate,
        fields: fieldLabels(c.fields),
        covers: c.covers ?? [],
      };
    });
}
