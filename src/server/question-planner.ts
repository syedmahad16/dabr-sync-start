/**
 * The question planner: turns the whole scope into the smallest set of extra
 * client questions that prevents future blockers.
 *
 * 1. Works out the preset checklist (rulebook requirements) this project will
 *    get, with the answer boxes each one already has.
 * 2. Spots third-party platforms in the scope and, if asked, researches online
 *    what the client must provide for each one (Gemini + Google Search).
 * 3. Gives the AI the full scope, the known facts, the preset checklist, the
 *    built-in blocker know-how, the research notes and the first-pass draft
 *    questions, and asks it to plan per deliverable (build, test, launch).
 * 4. Cleans the result: removes anything the preset checklist or the facts
 *    already cover, merges near-duplicates, and orders by when it's needed.
 */
import { createServerFn } from "@tanstack/react-start";
import { GATE_ORDER } from "@/lib/domain";
import { detectPlatforms, playbookForPrompt } from "@/lib/platform-playbook";
import { REQUIREMENT_CONTENT } from "@/lib/requirement-content";
import {
  containment,
  coveringPreset,
  dedupeQuestions,
  fieldLabels,
  isCoveredByPreset,
  similarity,
  tokens,
  type CoveredRequirement,
} from "@/lib/question-dedupe";
import {
  planRequirements,
  resolveActiveModules,
  type RequirementTemplate,
} from "@/lib/rulebook-engine";
import { getServiceSupabase } from "@/server/db";
import {
  callModel,
  parseModelJson,
  researchWithWebSearch,
  sanitizeQuestions,
  type ProposedQuestion,
} from "@/server/extract";

export interface PlanQuestionsInput {
  sources: { sow: string; preexisting_qa: string; transcript: string };
  modules: string[];
  facts: Array<{ key: string; value: string; confirmed: boolean; confidence?: string }>;
  /** Draft questions from the first read of each document part. */
  candidates: ProposedQuestion[];
  /** Look the platforms up online first. */
  research: boolean;
}

export type { CoveredRequirement };

export interface PlanQuestionsResult {
  questions: ProposedQuestion[];
  covered: CoveredRequirement[];
  deliverables: Array<{ name: string; module: string }>;
  platforms: string[];
  research: { used: boolean; notes?: string; error?: string };
  removedAsCovered: number;
  /** First-draft questions that aren't in the plan as they were, and why. */
  setAside: Array<{ question: ProposedQuestion; reason: string }>;
  warnings: string[];
}

const MAX_SCOPE_CHARS = 60_000;

/* ─────────────────────────── helpers ─────────────────────────── */

function buildScopeText(
  sources: PlanQuestionsInput["sources"],
  maxChars = MAX_SCOPE_CHARS,
): {
  text: string;
  truncated: boolean;
} {
  const parts: Array<[string, string]> = [
    ["SCOPE OF WORK", sources.sow],
    ["PRE-EXISTING Q&A", sources.preexisting_qa],
    ["CALL TRANSCRIPT", sources.transcript],
  ];
  let budget = maxChars;
  let truncated = false;
  const out: string[] = [];
  for (const [label, raw] of parts) {
    const t = (raw ?? "").trim();
    if (!t) continue;
    const take = t.slice(0, Math.max(budget, 0));
    if (take.length < t.length) truncated = true;
    if (take) out.push(`=== ${label} ===\n${take}`);
    budget -= take.length;
  }
  return { text: out.join("\n\n"), truncated };
}

/**
 * Access and anything slow to arrange is needed before kickoff; the client
 * can't see later-stage questions until the earlier stage clears.
 */
function fixGates(qs: ProposedQuestion[]): ProposedQuestion[] {
  return qs.map((q) => {
    if (q.gate === "access_compliance") return q;
    // Anything asking for access is slow to arrange: always first stage.
    const asksForAccess =
      q.type === "access" || /\b(access|invite|login|admin rights|manager role)\b/i.test(q.title);
    // Other blockers (API, transfer, porting, legal entity) move up when they're a must.
    const mustBlocker =
      q.priority === "must" &&
      q.gate === "kickoff" &&
      /\b(api|integration|transfer|port|legal|ein|entity)\b/i.test(
        `${q.title} ${q.prevents ?? ""}`,
      );
    return asksForAccess || mustBlocker ? { ...q, gate: "access_compliance" as const } : q;
  });
}

function orderQuestions(qs: ProposedQuestion[]): ProposedQuestion[] {
  return [...qs].sort((a, b) => {
    const g = GATE_ORDER.indexOf(a.gate) - GATE_ORDER.indexOf(b.gate);
    if (g !== 0) return g;
    return (a.priority === "should" ? 1 : 0) - (b.priority === "should" ? 1 : 0);
  });
}

/* ─────────────────────────── prompts ─────────────────────────── */

const RESEARCH_PROMPT = `You research third-party software for a marketing/automation agency that is onboarding a new client.
For each platform listed, search the web and report what the CLIENT must provide or do so the agency can connect to it or build on it:
access type (invite, delegated user, API key, owner approval), IDs the agency will need, plan/tier limits that block integrations, extra fees, and typical waiting times.
Be concise: at most 6 short bullets per platform, under a heading with the platform name. Only state what you found; say "unclear" rather than guess.`;

const PLANNER_PROMPT = `You are the onboarding planner for DABR, an agency that builds AI voice agents, AI text assistants (chatbots), GoHighLevel (GHL) CRM systems, websites and booking integrations for small businesses.
Your job: before work starts, make sure the client is asked everything the team will need, so the project never stalls waiting on the client.

You receive: the full scope documents, facts already known, the PRESET CHECKLIST the client will already be asked (with its answer boxes), blocker know-how, optional web research notes, and draft questions from a first read of the documents.

Work in this order (think silently, output only JSON):
1. List every deliverable the scope promises (each AI agent, integration, workflow, sequence, page, campaign, report, migration...).
2. For each deliverable, walk through building it, testing it and launching it. Note every piece of information, access, file, decision or approval the team would need from the client. Use the blocker know-how and research notes as prompts, but only where they apply to THIS scope.
3. Remove anything the preset checklist already asks for (same information, even if worded differently) and anything already known from the facts. Only ask to confirm a known fact if its confidence is low.
4. The draft questions from the first read are KEPT and asked anyway (except exact repeats of the preset checklist). Don't re-list them. Add what they and the checklist miss. If a draft is badly worded or missing answer boxes, you may return an improved version on the same topic; it replaces the draft.
5. Put related details in one question with several answer boxes rather than many tiny questions. Aim for the smallest set that removes every blocker: usually 5 to 20 questions.

Return ONLY valid JSON, no prose, no markdown fences:
{
  "deliverables": [{"name": string, "module": "core"|"voice_ai"|"ai_chat"|"a2p"|"booking"|"website"|"domain"|"ghl_buildout"}],
  "questions": [{
    "title": string,
    "description": string,
    "prevents": string,
    "priority": "must"|"should",
    "source_quote": string,
    "module": "core"|"voice_ai"|"ai_chat"|"a2p"|"booking"|"website"|"domain"|"ghl_buildout",
    "type": "info"|"file"|"access"|"decision"|"approval",
    "gate": "access_compliance"|"kickoff"|"build"|"testing"|"go_live",
    "fields": [{"key": string, "label": string, "inputType": "text"|"tel"|"email"|"url"|"textarea"|"choice"|"group", "options"?: string[], "itemLabel"?: string, "subfields"?: [{"key": string, "label": string, "inputType": "text"|"tel"|"email"|"url"|"textarea"|"choice"}]}]
  }]
}

Rules:
- title: the question as the client sees it, short and polite.
- description: 1-2 friendly sentences telling the client why we need it.
- prevents: for the agency only, the specific blocker this avoids (e.g. "Can't connect Mindbody without each location's Site ID").
- priority: "must" if work cannot start or finish without it, "should" if it avoids rework or delays.
- source_quote: a short literal quote from the scope this relates to, or "" if it comes from know-how.
- gate: when the answer is needed. access_compliance = before kickoff (access, compliance, anything slow to arrange); kickoff = details needed to build; testing = sign-offs on built work; go_live = launch.
- Never ask for passwords, PINs, API secrets or tokens in a question. Ask for an invite / delegated access, or ask who can create an API key (the team collects keys securely).
- Every distinct piece of information gets its own field. Split names (first/last), addresses (street/city/state/ZIP) and contact details (name/email/phone).
- If the same details repeat (per location, per staff member, per calendar...), use one field with "inputType": "group", an "itemLabel" and "subfields".
- Use "choice" with options for yes/no and pick-one answers.
- A2P / texting registration: ask the client ONLY for business details (legal name, EIN, business type, address, website, authorized representative). Never ask the client for the messaging part (use-case descriptions, sample messages, opt-in or opt-out wording, consent flow, message volume, routing): DABR writes those.
- voice_ai is ONLY an AI that answers or makes PHONE CALLS. An AI that replies to texts, web chat or social DMs (chatbot, "AI text assistant", Conversation AI) is ai_chat: don't ask it voice questions (phone lines, call transfers, ring order, call scripts). Missed-call text-back is a GHL automation, not voice_ai.`;

/** Letters and digits only: "sub‑account" (any hyphen) and "subaccount" match. */
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Same question title, allowing rewording and added detail. */
function sameTitle(a: string, b: string): boolean {
  if (squash(a) === squash(b)) return true;
  const x = tokens(a.replace(/[\u2010-\u2015-]/g, ""));
  const y = tokens(b.replace(/[\u2010-\u2015-]/g, ""));
  // "Direct staff line" is wholly inside "Direct staff line for human fallback".
  return similarity(x, y) >= 0.75 || (x.size >= 2 && containment(x, y) === 1);
}

/**
 * Keeps every first-draft question except verified repeats: ones the preset
 * checklist already asks, and ones a planned question asks again (the planned
 * version is kept: it has better wording and the "prevents" note).
 * Repeats are returned with the reason, so the admin can restore any.
 */
function splitDrafts(
  drafts: ProposedQuestion[],
  planned: ProposedQuestion[],
  covered: CoveredRequirement[],
): { kept: ProposedQuestion[]; setAside: PlanQuestionsResult["setAside"] } {
  const plannedSets = planned.map((q) => ({
    q,
    all: tokens(`${q.title} ${fieldLabels(q.fields).join(" ")}`),
  }));
  const kept: ProposedQuestion[] = [];
  const setAside: PlanQuestionsResult["setAside"] = [];
  for (const d of dedupeQuestions(drafts)) {
    const preset = coveringPreset(d, covered);
    if (preset) {
      setAside.push({ question: d, reason: `Already asked by the checklist: “${preset.title}”.` });
      continue;
    }
    const all = tokens(`${d.title} ${fieldLabels(d.fields).join(" ")}`);
    const twin = plannedSets.find(
      (p) => sameTitle(d.title, p.q.title) || similarity(p.all, all) >= 0.7,
    );
    if (twin) {
      setAside.push({ question: d, reason: `The plan asks this as “${twin.q.title}”.` });
      continue;
    }
    kept.push(d);
  }
  return { kept, setAside };
}

/* ─────────────────────────── server fn ─────────────────────────── */

export const planQuestionsFn = createServerFn({ method: "POST" })
  .validator((input: PlanQuestionsInput) => input)
  .handler(async ({ data }: { data: PlanQuestionsInput }): Promise<PlanQuestionsResult> => {
    const warnings: string[] = [];
    const modules = Array.from(resolveActiveModules(data.modules ?? []));
    const confirmed = (data.facts ?? []).filter((f) => f.confirmed && f.value?.trim());

    // 1. Preset checklist for this project (plus intentionally skipped items so AI won't re-ask them)
    let covered: CoveredRequirement[] = [];
    let skippedCovered: CoveredRequirement[] = [];
    try {
      const supabase = getServiceSupabase();
      const { data: templates, error } = await supabase.from("requirement_templates").select("*");
      if (error) throw error;
      const tplList = (templates ?? []) as RequirementTemplate[];
      const planned = planRequirements(
        tplList,
        data.modules ?? [],
        confirmed.map((f) => ({ fact_key: f.key, value: f.value })),
      );
      covered = planned.included.map((r) => ({
        title: r.title,
        module: r.module,
        owner: r.owner,
        gate: r.gate,
        fields: fieldLabels(REQUIREMENT_CONTENT[r.template_key]?.fields),
        covers: REQUIREMENT_CONTENT[r.template_key]?.covers ?? [],
      }));
      const tplByKey = new Map(tplList.map((t) => [t.template_key, t]));
      skippedCovered = planned.skipped.map((s) => {
        const t = tplByKey.get(s.template_key);
        return {
          title: s.title,
          module: t?.module ?? "core",
          owner: "client" as const,
          gate: t?.gate,
          fields: fieldLabels(REQUIREMENT_CONTENT[s.template_key]?.fields),
          covers: REQUIREMENT_CONTENT[s.template_key]?.covers ?? [],
        };
      });
    } catch (err) {
      warnings.push(
        `Couldn't load the preset checklist, so some questions may repeat it (${err instanceof Error ? err.message : "unknown error"}).`,
      );
    }
    const allBlocked = [...covered, ...skippedCovered];

    // 2. Platforms + optional research
    const scope = buildScopeText(data.sources);
    if (scope.truncated)
      warnings.push(
        "The documents are very long, so only the first 60,000 characters were studied.",
      );
    const factText = (data.facts ?? []).map((f) => `${f.key} ${f.value}`).join("\n");
    const platforms = detectPlatforms(`${scope.text}\n${factText}`);
    const platformNames = new Set(platforms.map((p) => p.name));
    for (const key of ["booking.platform", "ghl.integration_source"]) {
      const v = (data.facts ?? []).find((f) => f.key === key)?.value?.trim();
      if (v && !/^(no|none|n\/a)$/i.test(v)) platformNames.add(v);
    }

    const research: PlanQuestionsResult["research"] = { used: false };
    if (data.research && platformNames.size > 0) {
      try {
        const notes = await researchWithWebSearch(
          `Platforms: ${Array.from(platformNames).join(", ")}\nModules sold: ${modules.join(", ")}`,
          RESEARCH_PROMPT,
        );
        if (notes.trim() && notes.trim() !== "{}") {
          research.used = true;
          research.notes = notes.trim().slice(0, 8000);
        }
      } catch (err) {
        research.error = err instanceof Error ? err.message : "Research failed";
        warnings.push("Online research didn't work this time, so built-in know-how was used.");
      }
    }

    // 3. Plan
    const candidates = sanitizeQuestions(data.candidates ?? []);
    const prompt = [
      `MODULES SOLD (with ones they require): ${modules.join(", ")}`,
      `KNOWN FACTS:\n${
        (data.facts ?? [])
          .filter((f) => f.value?.trim())
          .map(
            (f) =>
              `- ${f.key}: ${f.value}${f.confirmed ? " (confirmed)" : ` (unconfirmed, ${f.confidence ?? "low"} confidence)`}`,
          )
          .join("\n") || "(none)"
      }`,
      `PRESET CHECKLIST (already asked, do NOT repeat):\n${
        covered
          .map(
            (c) =>
              `- [${c.module}] ${c.title}${c.owner === "internal" ? " (agency task)" : ""}${c.fields.length ? ` | boxes: ${c.fields.join("; ")}` : ""}`,
          )
          .join("\n") || "(not available)"
      }`,
      `BLOCKER KNOW-HOW:\n${playbookForPrompt(modules, platforms)}`,
      research.notes ? `WEB RESEARCH NOTES:\n${research.notes}` : "",
      `DRAFT QUESTIONS FROM FIRST READ:\n${
        candidates
          .map((q) => `- [${q.module}] ${q.title} | boxes: ${fieldLabels(q.fields).join("; ")}`)
          .join("\n") || "(none)"
      }`,
      scope.text,
    ]
      .filter(Boolean)
      .join("\n\n");

    // If Gemini is rate-limited or down, Groq makes the plan. Its free tier takes
    // about 8,000 tokens a minute, so it gets a shortened version of the same input.
    const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n)}\n[...shortened]` : t);
    const groqPrompt = [
      `MODULES SOLD (with ones they require): ${modules.join(", ")}`,
      `KNOWN FACTS:\n${cut(
        (data.facts ?? [])
          .filter((f) => f.value?.trim() && (f.confirmed || f.confidence === "high"))
          .map((f) => `- ${f.key}: ${f.value.slice(0, 160)}`)
          .join("\n") || "(none)",
        1200,
      )}`,
      `PRESET CHECKLIST (already asked, do NOT repeat):\n${cut(
        covered
          .filter((c) => c.owner !== "internal")
          .map((c) => `- ${c.title}`)
          .join("\n") || "(not available)",
        2500,
      )}`,
      `BLOCKER KNOW-HOW:\n${cut(playbookForPrompt(modules, platforms), 1500)}`,
      research.notes ? `WEB RESEARCH NOTES:\n${cut(research.notes, 1500)}` : "",
      `DRAFT QUESTIONS (kept anyway, don't repeat):\n${cut(
        candidates.map((q) => `- ${q.title}`).join("\n") || "(none)",
        1000,
      )}`,
      buildScopeText(data.sources, 7000).text,
      "Shortened input: return at most 12 questions and keep descriptions to one sentence.",
    ]
      .filter(Boolean)
      .join("\n\n");

    let planned: ProposedQuestion[] | null = null;
    let deliverables: PlanQuestionsResult["deliverables"] = [];
    try {
      const res = await callModel(prompt, PLANNER_PROMPT, {
        prefer: "gemini",
        timeoutMs: 120000,
        feature: "question planner",
        groqPrompt,
      });
      if (res.served === "groq")
        warnings.push(
          "Gemini was busy or rate-limited, so Groq made this plan from a shortened version of the documents. Re-plan later for the full-detail version.",
        );
      const parsed = parseModelJson<{
        deliverables?: unknown;
        questions?: unknown;
      }>(res.text);
      if (parsed && Array.isArray(parsed.questions)) {
        planned = sanitizeQuestions(parsed.questions).map((q) => ({
          ...q,
          origin: "plan" as const,
        }));
        deliverables = (Array.isArray(parsed.deliverables) ? parsed.deliverables : [])
          .filter(
            (d): d is { name: string; module?: string } =>
              Boolean(d) && typeof (d as { name?: unknown }).name === "string",
          )
          .map((d) => ({ name: d.name, module: typeof d.module === "string" ? d.module : "core" }))
          .slice(0, 40);
      } else {
        warnings.push(
          "The AI's plan couldn't be read, so the first-read questions are shown instead.",
        );
      }
    } catch (err) {
      warnings.push(
        `Planning failed (${err instanceof Error ? err.message : "unknown error"}), so the first-read questions are shown instead.`,
      );
    }

    // 4. Clean up
    // The plan ADDS to the first-read drafts. A draft only goes when the code can
    // see it's a repeat: the preset checklist asks it, or a planned question does.
    const drafts = candidates.map((q) => ({ ...q, origin: "document" as const }));
    const plannedList = planned ?? [];
    const plannedClean = dedupeQuestions(
      plannedList.filter((q) => !isCoveredByPreset(q, allBlocked)),
    );
    const { kept: draftsKept, setAside } = splitDrafts(drafts, plannedClean, allBlocked);
    const pool = [...plannedList, ...drafts];
    const questions = orderQuestions(fixGates([...plannedClean, ...draftsKept])).slice(0, 40);

    return {
      questions,
      covered,
      deliverables,
      platforms: Array.from(platformNames),
      research,
      removedAsCovered: pool.filter((q) => isCoveredByPreset(q, allBlocked)).length,
      setAside,
      warnings,
    };
  });
