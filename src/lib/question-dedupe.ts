/**
 * Spots client questions that repeat each other or the preset checklist.
 * Used by the question planner, the admin UI (blocks adding/restoring dupes),
 * and when an onboarding is generated, so a repeat can't reach the client.
 */
import type { RequirementField } from "@/lib/requirement-content";
import { getRequirementContent } from "@/lib/requirement-content";

/** The parts of a question the checks look at. */
export interface QuestionLike {
  title: string;
  module?: string;
  fields?: RequirementField[];
}

export interface CoveredRequirement {
  template_key?: string;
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

const SYNONYMS: Record<string, string> = {
  business: "company",
  legal: "official",
  dba: "brand",
  ein: "taxid",
  tax: "taxid",
  sms: "text",
  texting: "text",
  phone: "number",
  telephone: "number",
  mobile: "number",
  cell: "number",
  registrar: "domain",
  dns: "domain",
  nameserver: "domain",
  nameservers: "domain",
  spf: "emaildomain",
  dkim: "emaildomain",
  dmarc: "emaildomain",
  calendars: "calendar",
  appointment: "calendar",
  appointments: "calendar",
  availability: "calendar",
  schedule: "calendar",
  scheduling: "calendar",
  staff: "team",
  user: "team",
  users: "team",
  member: "team",
  members: "team",
  access: "login",
  permission: "login",
  permissions: "login",
  invite: "login",
  delegated: "login",
};

export function tokens(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .replace(/\bsub[\s\u2010-\u2015-]+account/g, "subaccount")
      .replace(/\bopt[\s-]+in/g, "optin")
      .replace(/\btax[\s-]+id/g, "taxid")
      .replace(/\b10[\s-]*dlc/g, "a2p")
      .replace(/\bsending[\s-]+domain/g, "emaildomain")
      .replace(/\bemail[\s-]+domain/g, "emaildomain")
      .replace(/[^a-z0-9 ]+/g, " ")
      .split(/\s+/)
      .map((w) => w.replace(/s$/, ""))
      .map((w) => SYNONYMS[w] ?? w)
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

interface TopicRule {
  name: string;
  matchCovered: (c: CoveredRequirement) => boolean;
  matchQuestion: (q: QuestionLike, text: string) => boolean;
}

/**
 * Broad topic guards so if A2P, Domain, Email Domain, or Calendars are already
 * on the checklist (or intentionally skipped), no variation of them can be added.
 */
const TOPIC_RULES: TopicRule[] = [
  {
    name: "A2P / SMS registration",
    matchCovered: (c) =>
      c.module === "a2p" || /\ba2p\b|\b10dlc\b|text-message.*registration/i.test(c.title),
    matchQuestion: (q, text) =>
      q.module === "a2p" ||
      /\b(a2p|10dlc|ein|tax\s*id|opt[\s-]?in|sms\s+(consent|registration|volume|compliance|campaign|brand)|text\s*(message|ing)\s+registration|authorized\s+rep(resentative)?|carrier\s+registration|messaging\s+compliance)\b/i.test(
        text,
      ),
  },
  {
    name: "Domain & DNS",
    matchCovered: (c) =>
      c.module === "domain" || /\b(domain\s+registrar|registrar\s*\/\s*dns)\b/i.test(c.title),
    matchQuestion: (q, text) =>
      q.module === "domain" ||
      /\b(domain\s+(registrar|access|login|transfer|dns|control|hosting)|registrar\s+(name|access|login)|nameserver|dns\s+(access|record|management)|mx\s+record)\b/i.test(
        text,
      ),
  },
  {
    name: "Email sending domain",
    matchCovered: (c) => /\bemail\s+sending\s+domain\b/i.test(c.title),
    matchQuestion: (_q, text) =>
      /\b(email\s+(sending\s+)?domain|sending\s+domain|spf|dkim|dmarc|dedicated\s+sending\s+domain)\b/i.test(
        text,
      ),
  },
  {
    name: "Calendars setup",
    matchCovered: (c) => /\bcalendars?\s+(required|needed)\b/i.test(c.title),
    matchQuestion: (_q, text) =>
      /\b(calendar\s+(setup|needed|required|id|link|name|availability|assignment|hours)|which\s+calendars|booking\s+calendar|round[\s-]robin\s+calendar|appointment\s+types?\s*&?\s*availability)\b/i.test(
        text,
      ),
  },
];

/** True when a question asks for what a preset requirement already asks for. */
export function isCoveredByPreset(q: QuestionLike, covered: CoveredRequirement[]): boolean {
  return Boolean(coveringPreset(q, covered));
}

/** The preset requirement that already asks what this question asks, if any. */
export function coveringPreset(
  q: QuestionLike,
  covered: CoveredRequirement[],
): CoveredRequirement | undefined {
  const fullText = `${q.title} ${fieldLabels(q.fields).join(" ")}`;
  for (const rule of TOPIC_RULES) {
    if (rule.matchQuestion(q, fullText)) {
      const hit = covered.find(rule.matchCovered);
      if (hit) return hit;
    }
  }

  const qTitle = tokens(q.title);
  const qFields = tokens(fieldLabels(q.fields).join(" "));
  const qAll = tokens(fullText);
  return covered.find((c) => {
    const internal = c.owner !== "client";
    const cTitle = tokens(c.title);
    const cAll = tokens(`${c.title} ${c.fields.join(" ")}`);
    if (!internal && similarity(qTitle, cTitle) >= 0.5) return true;
    for (const phrase of c.covers ?? []) {
      const p = tokens(phrase);
      if (
        p.size &&
        ((containment(p, qTitle) === 1 &&
          containment(qTitle, tokens(`${phrase} ${c.title} ${c.fields.join(" ")}`)) >= 0.35) ||
          (containment(p, qAll) === 1 && containment(qTitle, cAll) >= 0.35))
      )
        return true;
    }
    if (internal || !c.fields.length || !qFields.size) return false;
    return containment(qFields, cAll) >= 0.6 && containment(qTitle, cAll) >= 0.35;
  });
}

/** Merges near-duplicate questions, keeping the one with more answer boxes. */
export function dedupeQuestions<Q extends QuestionLike>(qs: Q[]): Q[] {
  const kept: Array<{ q: Q; title: Set<string>; all: Set<string>; text: string }> = [];
  const size = (q: QuestionLike) => fieldLabels(q.fields).length;
  for (const q of qs) {
    const text = `${q.title} ${fieldLabels(q.fields).join(" ")}`;
    const title = tokens(q.title);
    const all = tokens(text);

    // Check topic-level duplication among custom/AI questions too (e.g. 2 A2P or 2 Domain questions)
    const matchedTopic = TOPIC_RULES.find((r) => r.matchQuestion(q, text));
    const dup = kept.find(
      (k) =>
        (matchedTopic && matchedTopic.matchQuestion(k.q, k.text)) ||
        similarity(k.title, title) >= 0.55 ||
        similarity(k.all, all) >= 0.5 ||
        containment(k.title, title) >= 0.7 ||
        containment(title, k.title) >= 0.7,
    );
    if (!dup) kept.push({ q, title, all, text });
    else if (size(q) > size(dup.q)) Object.assign(dup, { q, title, all, text });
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
