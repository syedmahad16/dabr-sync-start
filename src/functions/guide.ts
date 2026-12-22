import { createServerFn } from "@tanstack/react-start";
import { FACT_CATALOG, RULEBOOK_SWITCHES, isYes, isNo } from "@/lib/fact-catalog";
import { MODULE_LABELS, SELLABLE_MODULES } from "@/lib/domain";
import { parseModelJson, verifiedQuote } from "@/functions/extract";
import { callModel } from "@/server/ai";

/**
 * Two helpers for the "Review facts" step:
 * - scanSwitchesFn reads ALL the documents at once and fills the rulebook
 *   switches. Per-chunk extraction misses them, because no single part of a
 *   scope says "no review funnel"; it's only clear from the whole deliverables list.
 * - adminGuideChatFn is the floating guide: it explains, discusses, and
 *   proposes changes that Mahad applies himself.
 */

export interface GuideSources {
  sow: string;
  preexisting_qa: string;
  transcript: string;
}

const SOURCE_NAMES: Record<keyof GuideSources, string> = {
  sow: "SCOPE OF WORK",
  preexisting_qa: "PRE-EXISTING Q&A",
  transcript: "CALL TRANSCRIPT",
};

/** All documents with headers, each capped so a long transcript can't crowd out the scope. */
function documentsText(sources: GuideSources, perDoc = 28000): string {
  return (Object.keys(SOURCE_NAMES) as Array<keyof GuideSources>)
    .filter((k) => sources[k]?.trim())
    .map((k) => {
      const t = sources[k].trim();
      return `===== ${SOURCE_NAMES[k]} =====\n${t.length > perDoc ? t.slice(0, perDoc) + "\n[...cut for length]" : t}`;
    })
    .join("\n\n");
}

function switchesForPrompt(): string {
  return RULEBOOK_SWITCHES.map(
    (s) =>
      `- ${s.key} (${s.kind === "yes_no" ? '"yes" or "no"' : 'a name, or "none"'}): ${s.label}. Effect: ${s.effect ?? ""}`,
  ).join("\n");
}

/* ───────────────────────── Switch scan ───────────────────────── */

export interface SwitchScanItem {
  key: string;
  /** null when the documents don't settle it. */
  value: string | null;
  status: "found" | "inferred" | "not_mentioned" | "unclear";
  reason: string;
  quote?: string;
  source?: keyof GuideSources;
}

/**
 * Groq answers in seconds but rejects big prompts on its free tier; Gemini takes
 * long documents but can be slow or rate-limited. Pick by size; each falls back
 * to the other inside callModel.
 */
function providerFor(prompt: string, system: string): "groq" | "gemini" {
  return prompt.length + system.length < 30000 ? "groq" : "gemini";
}

const SCAN_PROMPT = `You fill in the "rulebook switches" for a new client onboarding at DABR, an agency that builds GoHighLevel (GHL) systems, AI voice agents, websites and booking integrations. You are given the client's documents (scope of work, Q&A, call transcript). Read ALL of them before deciding.

The switches and what each one changes in the client's checklist:
${switchesForPrompt()}

For EVERY switch return one entry. Reply ONLY with JSON, no fences:
{"switches": [{"key": string, "value": string|null, "status": "found"|"inferred"|"not_mentioned"|"unclear", "reason": string, "quote": string, "source": "sow"|"preexisting_qa"|"transcript"}]}

How to decide:
- "found": a document states it directly. Give the exact sentence in "quote" (copied word for word, max 200 chars) and which document in "source".
- "inferred": a confident conclusion from the documents as a whole. The scope of work lists what was sold, so a deliverable that's NOT in its deliverables list is not in scope: e.g. ghl.review_funnel = "no" with reason "Not in the scope's deliverables list". Quote the closest relevant line if there is one.
- "not_mentioned": nothing in the documents touches it. value null.
- "unclear": the documents point both ways or only hint. value null, and say in "reason" exactly what's ambiguous and what to ask the client.
- ghl.existing_subaccount: "no" if DABR is setting up / creating a new GHL account; "yes" if the client already uses GHL (their own or another agency's).
- ghl.subaccount_transfer: "yes" only if the sub-account is with another agency and must move to DABR.
- booking.platform: the booking/scheduling software the client ALREADY uses and keeps (Mindbody, Boulevard, Vagaro, Jane, Calendly, Acuity...). If they will book only with GHL calendars, value "none (GHL calendars)" with status "found" or "inferred".
- ghl.integration_source: every outside system that must connect or sync with GHL, comma separated. "none" if the scope says GHL replaces everything.
- ghl.import_source: every existing contact list to bring into GHL (name the source and size if given).
- payments.provider: the payment provider connected to GHL (e.g. "Stripe"). If payments through GHL are in scope but no provider is named, value "unknown - provider not named" with status "unclear".
- website.has_current: "yes" if the client has a website today (a URL, a redesign, a rebuild, "their current site").
- ghl.meta_ads: "yes" if they run or will run Facebook/Instagram ads or Meta lead forms into GHL.
- When one document leaves something open ("confirm whether...") and another settles it (e.g. the call transcript), use the settled answer and say which document settled it. If nothing settles it, status "unclear".
- "reason" is one short plain sentence Mahad can read at a glance. Never copy wording from these instructions into "quote".`;

export const scanSwitchesFn = createServerFn({ method: "POST" })
  .validator((input: { sources: GuideSources }) => input)
  .handler(async ({ data }): Promise<{ items: SwitchScanItem[] }> => {
    const docs = documentsText(data.sources);
    if (!docs) return { items: [] };
    const res = await callModel(docs, SCAN_PROMPT, {
      // If Gemini is busy, Groq reads a shortened copy (its free tier is small).
      groqPrompt: documentsText(data.sources, 7000),
      feature: "switch scan",
      prefer: providerFor(docs, SCAN_PROMPT),
      timeoutMs: 45000,
    });
    const parsed = parseModelJson<{ switches?: unknown }>(res.text);
    const list = (Array.isArray(parsed?.switches) ? parsed.switches : []) as Array<
      Record<string, unknown>
    >;
    const allText = Object.values(data.sources).join("\n\n");
    const items: SwitchScanItem[] = [];
    for (const s of RULEBOOK_SWITCHES) {
      const raw = list.find((x) => x?.key === s.key);
      if (!raw) {
        items.push({
          key: s.key,
          value: null,
          status: "not_mentioned",
          reason: "Not mentioned in the documents.",
        });
        continue;
      }
      let status = (
        ["found", "inferred", "not_mentioned", "unclear"].includes(raw.status as string)
          ? raw.status
          : "unclear"
      ) as SwitchScanItem["status"];
      let value = typeof raw.value === "string" && raw.value.trim() ? raw.value.trim() : null;
      if (s.kind === "yes_no" && value) value = isYes(value) ? "yes" : isNo(value) ? "no" : null;
      // payments.provider "yes" carries no name: keep it as unknown so it's visible.
      if (s.key === "payments.provider" && value && isYes(value))
        value = "unknown - provider not named";
      if (value === null && (status === "found" || status === "inferred")) status = "unclear";
      if (status === "not_mentioned" || status === "unclear") {
        if (!(s.kind === "text" && value && /^unknown/i.test(value))) value = null;
      }
      const quote = typeof raw.quote === "string" ? verifiedQuote(raw.quote, allText) : undefined;
      // "Found" needs a real quote; without one it's only an inference.
      if (status === "found" && !quote) status = "inferred";
      items.push({
        key: s.key,
        value,
        status,
        reason:
          typeof raw.reason === "string" && raw.reason.trim()
            ? raw.reason.trim().slice(0, 300)
            : status === "not_mentioned"
              ? "Not mentioned in the documents."
              : "",
        ...(quote ? { quote } : {}),
        ...(["sow", "preexisting_qa", "transcript"].includes(raw.source as string)
          ? { source: raw.source as keyof GuideSources }
          : {}),
      });
    }
    return { items };
  });

/* ───────────────────────── Floating guide chat ───────────────────────── */

export interface GuideMessage {
  role: "admin" | "ai";
  text: string;
}

export interface GuideContext {
  step: string;
  projectName: string;
  modules: string[];
  facts: Array<{ key: string; value: string; confirmed: boolean; source: string; quote?: string }>;
  switchNotes: Record<string, { status: string; reason: string; quote?: string }>;
  conflicts: Array<{
    id: string;
    key: string;
    value_a: string;
    source_a: string;
    quote_a?: string;
    value_b: string;
    source_b: string;
    quote_b?: string;
  }>;
}

export type GuideChange =
  | { type: "set_fact"; key: string; value: string; reason: string }
  | { type: "resolve_conflict"; id: string; key: string; value: string; reason: string }
  | { type: "set_module"; module: string; on: boolean; reason: string };

export interface GuideProposal {
  summary: string;
  changes: GuideChange[];
}

const LABELS = new Map([...FACT_CATALOG, ...RULEBOOK_SWITCHES].map((f) => [f.key, f.label]));

const GUIDE_PROMPT = `You are the onboarding guide inside DABR's admin tool. DABR builds GoHighLevel (GHL) systems, AI voice agents, websites and booking integrations. Mahad, the admin, is turning a client's scope of work, Q&A and call transcript into an onboarding checklist. He doesn't remember every detail of the documents: you have them all, so answer from them and quote them.

How the tool works:
- "What was sold" modules decide which groups of requirements the client gets (${SELLABLE_MODULES.map((m) => `${m} = ${MODULE_LABELS[m] ?? m}`).join(", ")}).
- Rulebook switches turn specific requirements on or off:
${switchesForPrompt()}
- Facts are details saved for the build. Only confirmed facts are saved.
- Conflicts are places where two parts of the documents give different values for the same fact; Mahad picks the right one.
- Client questions (step 3) are edited with the separate question assistant on that step, not by you.

Reply ONLY with JSON, no fences:
{"reply": string, "proposal": null | {"summary": string, "changes": [CHANGE]}}
CHANGE is one of:
{"type": "set_fact", "key": string, "value": string, "reason": string}  (for switches too; yes/no switches take "yes" or "no"; "" clears a value)
{"type": "resolve_conflict", "id": string, "value": string, "reason": string}  (id from the conflict list; value can combine both sides when both are right)
{"type": "set_module", "module": string, "on": boolean, "reason": string}

How to behave:
- GUIDE FIRST. Explain in plain words what a switch or conflict means, what the documents actually say (quote them, say which document), what each choice would change in the client's checklist, and what you recommend and why. If the documents don't settle it, say so and suggest what to ask the client.
- Only include a "proposal" when Mahad asks you to change, set, pick, fix or fill something, or agrees with your recommendation ("yes", "do it", "go with that"). In "reply", say what you're proposing and that it's waiting for his OK: nothing changes until he clicks Apply.
- Never invent facts that aren't in the documents. Never ask for passwords or API keys.
- Name switches, facts and modules by their labels ("Booking platform"), never by their keys ("booking.platform").
- Keep replies short and scannable: short paragraphs or "- " bullets, no markdown headings or bold.`;

export const adminGuideChatFn = createServerFn({ method: "POST" })
  .validator(
    (input: {
      message: string;
      history?: GuideMessage[];
      sources: GuideSources;
      context: GuideContext;
    }) => input,
  )
  .handler(async ({ data }) => {
    const c = data.context;
    const history = (data.history ?? [])
      .slice(-12)
      .map((m) => `${m.role === "admin" ? "Mahad" : "You"}: ${m.text.slice(0, 1500)}`)
      .join("\n");
    const factLine = (f: GuideContext["facts"][number]) =>
      `- ${f.key} (${LABELS.get(f.key) ?? f.key}) = ${JSON.stringify(f.value.slice(0, 400))} [${f.confirmed ? "confirmed" : "not confirmed"}, from ${f.source}]`;
    const switchKeys = new Set(RULEBOOK_SWITCHES.map((s) => s.key));
    const promptTemplate = `Mahad is on the "${c.step}" step. Project: ${c.projectName || "(unnamed)"}.
Modules selected: ${c.modules.join(", ") || "none"}

Rulebook switches now:
${RULEBOOK_SWITCHES.map((s) => {
  const f = c.facts.find((x) => x.key === s.key);
  const note = c.switchNotes[s.key];
  return `- ${s.key} = ${f ? JSON.stringify(f.value) + (f.confirmed ? " (confirmed)" : " (AI suggestion, not confirmed)") : "empty"}${note ? ` | scan: ${note.status}: ${note.reason}` : ""}`;
}).join("\n")}

Other facts:
${
  c.facts
    .filter((f) => !switchKeys.has(f.key))
    .slice(0, 60)
    .map(factLine)
    .join("\n") || "(none)"
}

Open conflicts:
${
  c.conflicts
    .map(
      (x) =>
        `- id ${x.id}: ${LABELS.get(x.key) ?? x.key} (${x.key})\n  A (${x.source_a}): ${JSON.stringify(x.value_a.slice(0, 600))}${x.quote_a ? ` quote: "${x.quote_a}"` : ""}\n  B (${x.source_b}): ${JSON.stringify(x.value_b.slice(0, 600))}${x.quote_b ? ` quote: "${x.quote_b}"` : ""}`,
    )
    .join("\n") || "(none)"
}

THE DOCUMENTS:
__DOCUMENTS__

Conversation so far:
${history || "(none)"}

Mahad: ${data.message.slice(0, 2000)}`;

    const prompt = promptTemplate.replace("__DOCUMENTS__", () =>
      documentsText(data.sources, 22000),
    );
    // A shorter copy in case this falls back to Groq (small free-tier limit).
    const groqPrompt = promptTemplate.replace("__DOCUMENTS__", () =>
      documentsText(data.sources, 6000),
    );
    const prefer = providerFor(prompt, GUIDE_PROMPT);
    const res = await callModel(prompt, GUIDE_PROMPT, {
      prefer,
      timeoutMs: 45000,
      feature: "guide",
      groqPrompt,
    });
    let parsed = parseModelJson<{ reply?: unknown; proposal?: unknown }>(res.text);
    // The model sometimes says "here's my proposal" but leaves "proposal" null: ask once more.
    const hasChanges = (p: typeof parsed) =>
      Boolean(
        p?.proposal &&
        typeof p.proposal === "object" &&
        Array.isArray((p.proposal as { changes?: unknown }).changes) &&
        (p.proposal as { changes: unknown[] }).changes.length,
      );
    if (
      parsed &&
      !hasChanges(parsed) &&
      typeof parsed.reply === "string" &&
      /\b(propos|apply|waiting for your|your (ok|approval)|confirm to apply)/i.test(parsed.reply)
    ) {
      try {
        const nudge = `\n\nYou: ${JSON.stringify(parsed)}\n\n(System: your reply describes changes but "proposal" is empty. Return the same JSON again with "proposal" filled in using the CHANGE shapes. If you didn't mean to propose anything, return it unchanged.)`;
        const retry = await callModel(`${prompt}${nudge}`, GUIDE_PROMPT, {
          prefer,
          timeoutMs: 45000,
          feature: "guide",
          groqPrompt: `${groqPrompt}${nudge}`,
        });
        const again = parseModelJson<{ reply?: unknown; proposal?: unknown }>(retry.text);
        if (hasChanges(again)) parsed = again;
      } catch {
        // Keep the first answer.
      }
    }
    if (!parsed)
      return {
        reply: "Sorry, the AI sent back something I couldn't read. Please try again.",
        proposal: null as GuideProposal | null,
      };

    const raw = (
      parsed.proposal && typeof parsed.proposal === "object" ? parsed.proposal : null
    ) as Record<string, unknown> | null;
    const conflictIds = new Map(c.conflicts.map((x) => [x.id, x.key]));
    const changes: GuideChange[] = [];
    const reasonOf = (x: Record<string, unknown>) =>
      typeof x.reason === "string" ? x.reason.slice(0, 300) : "";
    for (const x of (Array.isArray(raw?.changes) ? raw.changes : []) as Array<
      Record<string, unknown>
    >) {
      if (!x || typeof x !== "object") continue;
      if (x.type === "set_fact" && typeof x.key === "string" && typeof x.value === "string") {
        const key = x.key.trim();
        if (!/^[a-z_]+\.[a-z0-9_]+$/.test(key)) continue;
        const sw = RULEBOOK_SWITCHES.find((s) => s.key === key);
        let value = x.value.trim();
        if (sw?.kind === "yes_no" && value) {
          if (!isYes(value) && !isNo(value)) continue;
          value = isYes(value) ? "yes" : "no";
        }
        changes.push({ type: "set_fact", key, value, reason: reasonOf(x) });
      } else if (
        x.type === "resolve_conflict" &&
        typeof x.id === "string" &&
        conflictIds.has(x.id) &&
        typeof x.value === "string" &&
        x.value.trim()
      ) {
        changes.push({
          type: "resolve_conflict",
          id: x.id,
          key: conflictIds.get(x.id)!,
          value: x.value.trim(),
          reason: reasonOf(x),
        });
      } else if (
        x.type === "set_module" &&
        typeof x.module === "string" &&
        (SELLABLE_MODULES as string[]).includes(x.module) &&
        typeof x.on === "boolean"
      ) {
        changes.push({ type: "set_module", module: x.module, on: x.on, reason: reasonOf(x) });
      }
    }
    return {
      // The chat shows plain text: drop markdown bold and headings the model adds anyway.
      reply:
        typeof parsed.reply === "string" && parsed.reply.trim()
          ? parsed.reply
              .trim()
              .replace(/\*\*(.+?)\*\*/g, "$1")
              .replace(/^#{1,6}\s+/gm, "")
          : "OK.",
      proposal: changes.length
        ? ({
            summary: typeof raw?.summary === "string" ? raw.summary : "",
            changes,
          } as GuideProposal)
        : null,
    };
  });
