import { createServerFn } from "@tanstack/react-start";
import {
  FACT_CATALOG,
  RULEBOOK_SWITCHES,
  factCatalogForPrompt,
  isPlaceholderValue,
  isUnknownValue,
} from "@/lib/fact-catalog";

const KNOWN_FACT_KEYS = new Set([...FACT_CATALOG, ...RULEBOOK_SWITCHES].map((f) => f.key));
const SWITCH_KEYS = new Set(RULEBOOK_SWITCHES.map((f) => f.key));

/** The AI sometimes invents a namespace ("payments.fees"); map it to the catalog key. */
function canonicalFactKey(key: string): string {
  if (KNOWN_FACT_KEYS.has(key)) return key;
  const leaf = key.split(".").pop() ?? key;
  const match = [...KNOWN_FACT_KEYS].filter((k) => k.endsWith(`.${leaf}`));
  return match.length === 1 ? match[0] : key;
}

/**
 * Keeps an "unknown…" value only if it carries real information: every name in
 * it must appear in the document (otherwise the AI made up the options).
 */
function groundedUnknown(key: string, value: string, text: string): boolean {
  if (!isUnknownValue(value)) return true;
  const names = value.match(/\b[A-Z][A-Za-z0-9]{2,}\b/g) ?? [];
  // A bare "unknown" only matters for a switch (it means "ask the client").
  if (names.length === 0)
    return SWITCH_KEYS.has(key) && /\w{4,}/.test(value.replace(/unknown/i, ""));
  // "unknown - possibly GoDaddy" is useful, if GoDaddy really is in the document.
  const lower = text.toLowerCase();
  return names.every((n) => lower.includes(n.toLowerCase()));
}
import { getEnv } from "@/server/db";
import { recordAiCall, type AiFeature } from "@/server/ai-usage";
import { DABR_ADMIN_CONTEXT } from "@/lib/dabr-context";

export interface ChunkExtractionInput {
  chunkIndex: number;
  text: string;
  sourceLabel: "sow" | "transcript" | "preexisting_qa";
}

export interface ProposedQuestionField {
  key: string;
  label: string;
  inputType: "text" | "tel" | "email" | "url" | "textarea" | "choice" | "group";
  options?: string[];
  /** For "group": a repeatable list, e.g. one entry per location. */
  itemLabel?: string;
  subfields?: ProposedQuestionField[];
}

export interface ProposedQuestion {
  id: string;
  title: string;
  description: string;
  module: string;
  type: "info" | "file" | "access" | "decision" | "approval";
  gate: "access_compliance" | "kickoff" | "build" | "testing" | "go_live";
  fields: ProposedQuestionField[];
  /** For Mahad only: the future blocker this question prevents. */
  prevents?: string;
  /** "must": work stalls without it. "should": avoids rework or delays. */
  priority?: "must" | "should";
  /** Words from the scope that led to the question. */
  sourceQuote?: string;
  /** Where the question came from. */
  origin?: "plan" | "document" | "assistant" | "manual";
  /** You changed it by hand, so a re-plan keeps it. */
  edited?: boolean;
  /** Whether Mahad selected this question to include in the client portal. */
  included?: boolean;
}

export interface ChunkExtractionResult {
  chunkIndex: number;
  modules_detected: string[];
  facts: Array<{
    key: string;
    value: string;
    /** Document the fact came from (sow | preexisting_qa | transcript). */
    source: string;
    /** Literal quote / section the AI cited. */
    quote?: string;
    confidence: "high" | "medium" | "low";
  }>;
  proposed_questions: ProposedQuestion[];
  contradictions: Array<{
    source_a: string;
    source_b: string;
    description: string;
  }>;
  rawResponse: string;
  retries: number;
}

export const EXTRACTION_SYSTEM_PROMPT =
  () => `You are extracting structured facts AND generating professional client onboarding questions from part of a client onboarding document (Scope of Work, Q&A, or transcript). Return ONLY valid JSON, no prose, no markdown fences.
Return this exact shape:
{
  "modules_detected": ["website"|"voice_ai"|"ai_chat"|"ghl_buildout"|"booking"|"a2p"|"domain"],
  "facts": [{"key": string, "value": string, "quote": string, "confidence": "high"|"medium"|"low"}],
  "proposed_questions": [
    {
      "id": string,
      "title": string,
      "description": string,
      "module": string,
      "type": "info"|"file"|"access"|"decision"|"approval",
      "gate": "access_compliance"|"kickoff"|"testing"|"go_live",
      "fields": [{"key": string, "label": string, "inputType": "text"|"tel"|"email"|"url"|"textarea"|"choice"|"group", "options"?: string[], "itemLabel"?: string, "subfields"?: [{"key": string, "label": string, "inputType": "text"|"tel"|"email"|"url"|"textarea"|"choice"}]}]
    }
  ],
  "contradictions": [{"source_a": string, "source_b": string, "description": string}]
}

Fact keys:
Use these exact keys whenever a fact matches one of them. The rulebook depends on them, so never rename them:
${factCatalogForPrompt()}
For anything else, use a short lowercase key in the form "module.snake_case_name".
For the yes/no keys, return "yes" or "no" only when the document makes it clear.

Rules:
- modules_detected: only modules the scope actually SELLS (a deliverable DABR builds). A passing mention ("the client's web person will embed the form", "their existing booking app") is not a sale.
- quote: copy the exact sentence or line from the input that states the fact (max 200 characters). Never use the document title or a heading as the quote. If no sentence states it, leave the fact out.
- value: only what the document says. If the document itself says something is uncertain, keep that in the value ("unknown - possibly <the options the document names>"). If the document doesn't mention the fact at all, leave the fact out: never output "unknown", "inferred", "n/a" or "not provided", and never copy wording from these instructions.
- ghl.integration_source: any system that must sync or connect with GHL (CRM, dispatch/field-service, POS, booking or accounting tool the client keeps as system of record). ghl.import_source: every contact list to import (name each source and its size if given).
- Only extract voice.* facts when a Voice AI agent is in scope.
- A2P / texting registration: ask the client ONLY for business details (legal name, EIN, business type, address, website, authorized representative). Never ask the client for the messaging part (use-case descriptions, sample messages, opt-in or opt-out wording, consent flow, message volume, routing): DABR writes those.
- voice_ai is ONLY an AI that answers or makes PHONE CALLS. An AI that replies to texts, web chat or social DMs (chatbot, "AI text assistant", Conversation AI) is ai_chat: don't ask it voice questions (phone lines, call transfers, ring order, call scripts). Missed-call text-back is a GHL automation, not voice_ai.
- NEVER ask for passwords, PINs, API secrets or tokens. For access, ask the client to invite DABR as a user (delegated access). For API keys, ask who can create one; the team collects it securely.
- For proposed_questions: inspect the specific software, platforms, and workflows mentioned (e.g. Mindbody, Yardi, Gingr, Jane, Voice AI, GHL) and generate clear, polite, professional client-facing questions for any missing details or delegated access needed.
- Never lump multiple distinct answers into 1 box: if a question asks for 2+ things (e.g. Legal Name and Friendly/DBA Name, or AI Number and Fallback Number), provide separate entries in "fields". A name made of parts (first/last), an address (street/city/state/ZIP) and a person (name/title/email/phone) are always split into separate fields.
- If the client may give the same set of details several times (per location, per person, per calendar...), use one field with "inputType": "group", an "itemLabel" (e.g. "Location") and "subfields" for each detail, so they can add as many entries as needed.
- Only flag a contradiction if two sources give genuinely conflicting values for the same fact. Formatting differences ("9 to 5:30" vs "9:00 AM - 5:30 PM", "Scarsdale, Rye" vs "Scarsdale and Rye") are NOT contradictions.
- Do NOT invent quotes or section names.
- If a field is not mentioned in this chunk, return [].`;

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Models tried in order; the AI usage page lists them too. */
export const GEMINI_MODELS = [
  "gemini-flash-latest",
  "gemini-3-flash-preview",
  "gemini-3.1-flash-lite-preview",
  "gemini-2.5-flash-lite",
];
export const GROQ_MODELS = ["openai/gpt-oss-20b", "qwen/qwen3.8-27b", "openai/gpt-oss-120b"];

async function callGeminiWithBackoff(
  prompt: string,
  apiKey: string,
  systemPrompt: string,
  opts: { timeoutMs?: number; webSearch?: boolean; feature?: AiFeature } = {},
): Promise<{ text: string; retries: number; model: string }> {
  const delays = [1500, 3000];
  let retries = 0;
  let lastError = "no model answered";

  // Each Gemini model has its own quota: when one is rate-limited, busy or
  // unavailable, go straight to the next instead of waiting on the same one.
  for (const model of GEMINI_MODELS) {
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      let res: Response;
      try {
        res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            // Key in a header, not the URL, so it never lands in logs.
            headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
            signal: AbortSignal.timeout(opts.timeoutMs ?? 30000),
            body: JSON.stringify({
              contents: [
                {
                  role: "user",
                  parts: [{ text: `${systemPrompt}\n\n---\n\n${prompt}` }],
                },
              ],
              // Google Search grounding can't be combined with JSON mode, so a
              // web-search call returns plain text notes instead.
              ...(opts.webSearch ? { tools: [{ google_search: {} }] } : {}),
              generationConfig: opts.webSearch
                ? { temperature: 0.2 }
                : { temperature: 0.1, responseMimeType: "application/json" },
            }),
          },
        );
      } catch (err) {
        // Timeout or network error: try the next model.
        await recordAiCall({ provider: "gemini", model, feature: opts.feature, status: 0 });
        lastError = `${model}: ${err instanceof Error ? err.name : "network error"}`;
        break;
      }

      if (res.ok) {
        const data = await res.json();
        const usage = data?.usageMetadata ?? {};
        await recordAiCall({
          provider: "gemini",
          model,
          feature: opts.feature,
          status: res.status,
          tokensIn: usage.promptTokenCount ?? null,
          tokensOut:
            usage.totalTokenCount != null && usage.promptTokenCount != null
              ? usage.totalTokenCount - usage.promptTokenCount
              : (usage.candidatesTokenCount ?? null),
        });
        // Grounded answers can be split over several parts.
        const parts: Array<{ text?: string }> = data?.candidates?.[0]?.content?.parts ?? [];
        const text = parts.map((p) => p.text ?? "").join("") || "{}";
        return { text, retries, model };
      }

      await recordAiCall({ provider: "gemini", model, feature: opts.feature, status: res.status });
      lastError = `${model}: status ${res.status}`;
      // Server trouble (500/503 "overloaded") often clears in seconds: retry this model.
      if (res.status >= 500 && attempt < delays.length) {
        retries++;
        await sleep(delays[attempt]);
        continue;
      }
      // 429 rate limit, 404 unknown model, 400/403 (e.g. a feature this model lacks)...
      break;
    }
  }

  throw new Error(`All Gemini models failed (last: ${lastError})`);
}

async function callGroq(
  prompt: string,
  apiKey: string,
  systemPrompt: string,
  feature?: AiFeature,
): Promise<{ text: string; retries: number }> {
  const models = GROQ_MODELS;
  const backoff = [2000, 5000];
  let retries = 0;
  for (const model of models) {
    for (let attempt = 0; attempt <= backoff.length; attempt++) {
      try {
        const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          signal: AbortSignal.timeout(25000),
          body: JSON.stringify({
            model,
            temperature: 0.1,
            reasoning_effort: "low",
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: prompt },
            ],
          }),
        });
        if (res.ok) {
          const data = await res.json();
          await recordAiCall({
            provider: "groq",
            model,
            feature,
            status: res.status,
            headers: res.headers,
            tokensIn: data?.usage?.prompt_tokens ?? null,
            tokensOut: data?.usage?.completion_tokens ?? null,
          });
          return { text: data?.choices?.[0]?.message?.content ?? "{}", retries };
        }
        await recordAiCall({
          provider: "groq",
          model,
          feature,
          status: res.status,
          headers: res.headers,
        });
        // 413: prompt too big for this model's limits; try the next one.
        if (res.status === 404 || res.status === 400 || res.status === 413) break;
        if (attempt < backoff.length) {
          retries++;
          await sleep(backoff[attempt]);
          continue;
        }
        break;
      } catch {
        // Timeout or network error: count it, it still used a request slot.
        await recordAiCall({ provider: "groq", model, feature, status: 0 });
        if (attempt < backoff.length) {
          retries++;
          await sleep(backoff[attempt]);
          continue;
        }
        break;
      }
    }
  }
  throw new Error("Groq models exhausted after retries");
}

/**
 * Calls Groq first (fast, cheap), falling back to Gemini.
 * With prefer "gemini" the order flips: used for big prompts (the whole scope),
 * which can go over Groq's free-tier size limits.
 */
/** Plain-text Gemini call with Google Search, for researching platforms. */
/**
 * Researches with web search: Gemini (Google Search) first, then Groq's
 * browser search tool, so research still works when Gemini is rate-limited.
 */
export async function researchWithWebSearch(prompt: string, systemPrompt: string): Promise<string> {
  const env = getEnv();
  let geminiError: unknown = null;
  if (env.GEMINI_API_KEY) {
    try {
      const res = await callGeminiWithBackoff(prompt, env.GEMINI_API_KEY, systemPrompt, {
        webSearch: true,
        timeoutMs: 60000,
        feature: "web research",
      });
      return res.text;
    } catch (err) {
      geminiError = err;
    }
  }
  if (env.GROQ_API_KEY) return groqWebSearch(prompt, systemPrompt, env.GROQ_API_KEY);
  throw geminiError ?? new Error("Web research needs GEMINI_API_KEY or GROQ_API_KEY");
}

/** Groq models with the built-in browser_search tool. */
async function groqWebSearch(
  prompt: string,
  systemPrompt: string,
  apiKey: string,
): Promise<string> {
  let lastError = "no model answered";
  for (const model of ["openai/gpt-oss-120b", "openai/gpt-oss-20b"]) {
    try {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(60000),
        body: JSON.stringify({
          model,
          temperature: 0.2,
          // Higher effort makes browsing sessions long and token-hungry.
          reasoning_effort: "low",
          tools: [{ type: "browser_search" }],
          tool_choice: "required",
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: prompt },
          ],
        }),
      });
      const data = res.ok ? await res.json() : null;
      await recordAiCall({
        provider: "groq",
        model,
        feature: "web research",
        status: res.status,
        headers: res.headers,
        tokensIn: data?.usage?.prompt_tokens ?? null,
        tokensOut: data?.usage?.completion_tokens ?? null,
      });
      const text = data?.choices?.[0]?.message?.content;
      if (typeof text === "string" && text.trim()) return text;
      lastError = `${model}: status ${res.status}`;
    } catch (err) {
      await recordAiCall({ provider: "groq", model, feature: "web research", status: 0 });
      lastError = `${model}: ${err instanceof Error ? err.name : "network error"}`;
    }
  }
  throw new Error(`Web research failed on Gemini and Groq (last: ${lastError})`);
}

export async function callModel(
  prompt: string,
  systemPrompt: string,
  opts: {
    prefer?: "groq" | "gemini";
    timeoutMs?: number;
    feature?: AiFeature;
    /**
     * A shorter prompt to use if the call falls back to Groq. Groq's free tier
     * takes about 8,000 tokens a minute, so a whole scope won't fit.
     */
    groqPrompt?: string;
  } = {},
): Promise<{ text: string; retries: number; served: "groq" | "gemini" }> {
  const env = getEnv();
  const geminiKey = env.GEMINI_API_KEY;
  const groqKey = env.GROQ_API_KEY;
  if (!geminiKey && !groqKey) {
    throw new Error("Neither GEMINI_API_KEY nor GROQ_API_KEY is configured on the server");
  }
  const viaGroq = async (p: string) => {
    const r = await callGroq(p, groqKey!, systemPrompt, opts.feature);
    return { text: r.text, retries: r.retries, served: "groq" as const };
  };
  const viaGemini = async () => {
    const r = await callGeminiWithBackoff(prompt, geminiKey!, systemPrompt, opts);
    return { text: r.text, retries: r.retries, served: "gemini" as const };
  };
  if (opts.prefer === "gemini" && geminiKey) {
    try {
      return await viaGemini();
    } catch (err) {
      if (!groqKey) throw err;
      return viaGroq(opts.groqPrompt ?? prompt);
    }
  }
  if (groqKey) {
    try {
      return await viaGroq(prompt);
    } catch (err) {
      if (!geminiKey) throw err;
      return viaGemini();
    }
  }
  return viaGemini();
}

/** Parses model output that should be JSON but may be wrapped in fences or prose. */
export function parseModelJson<T>(raw: string): T | null {
  const cleaned = raw
    .replace(/^\s*```(?:json)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

const QUESTION_TYPES = ["info", "file", "access", "decision", "approval"] as const;
const QUESTION_GATES = ["access_compliance", "kickoff", "build", "testing", "go_live"] as const;
const INPUT_TYPES = ["text", "tel", "email", "url", "textarea", "choice", "group"] as const;

function sanitizeFields(raw: unknown, allowGroup: boolean): ProposedQuestionField[] {
  const list = Array.isArray(raw) ? raw : [];
  const used = new Set<string>();
  return list
    .filter((f): f is Record<string, unknown> => Boolean(f) && typeof f === "object")
    .filter((f) => typeof f.label === "string" && f.label.trim())
    .map((f, j) => {
      let inputType = INPUT_TYPES.includes(f.inputType as (typeof INPUT_TYPES)[number])
        ? (f.inputType as ProposedQuestionField["inputType"])
        : "text";
      const options = Array.isArray(f.options)
        ? f.options.filter((o): o is string => typeof o === "string").slice(0, 20)
        : undefined;
      const subfields =
        inputType === "group" && allowGroup ? sanitizeFields(f.subfields, false) : [];
      if (inputType === "choice" && !options?.length) inputType = "text";
      if (inputType === "group" && subfields.length === 0) inputType = "textarea";
      let key = typeof f.key === "string" && f.key.trim() ? f.key.trim() : `field_${j + 1}`;
      while (used.has(key)) key = `${key}_${j + 1}`;
      used.add(key);
      return {
        key,
        label: String(f.label).trim(),
        inputType,
        ...(options?.length && inputType === "choice" ? { options } : {}),
        ...(inputType === "group"
          ? {
              subfields,
              itemLabel: typeof f.itemLabel === "string" && f.itemLabel ? f.itemLabel : "Entry",
            }
          : {}),
      } as ProposedQuestionField;
    });
}

/** Field labels that would collect a secret. Clients must never type these into the portal. */
const SECRET_FIELD =
  /\b(pass ?words?|passcodes?|pins?|secrets?|api ?keys?|access ?tokens?|tokens?|security (code|question)|2fa|one[- ]time code|credentials?|login details)\b/i;

function stripSecretFields(fields: ProposedQuestionField[]): {
  kept: ProposedQuestionField[];
  removed: number;
} {
  let removed = 0;
  const kept = fields
    .map((f) =>
      f.subfields?.length
        ? {
            ...f,
            subfields: f.subfields.filter((s) => !SECRET_FIELD.test(s.label) || (removed++, false)),
          }
        : f,
    )
    .filter((f) => {
      if (SECRET_FIELD.test(f.label) || (f.inputType === "group" && !(f.subfields ?? []).length)) {
        removed++;
        return false;
      }
      return true;
    });
  return { kept, removed };
}

/** Makes AI-proposed questions safe to render: fills defaults, drops junk and secrets. */
export function sanitizeQuestions(input: unknown): ProposedQuestion[] {
  if (!Array.isArray(input)) return [];
  return input
    .filter((q): q is Record<string, unknown> => Boolean(q) && typeof q === "object")
    .filter((q) => typeof q.title === "string" && q.title.trim())
    .map((q, i) => {
      const stripped = stripSecretFields(sanitizeFields(q.fields, true));
      const removed = stripped.removed;
      // Without the password, a username/login field is half a credential: drop it too.
      const fields =
        removed > 0
          ? stripped.kept.filter((f) => !/\b(user ?name|login|log-in|sign[- ]in)\b/i.test(f.label))
          : stripped.kept;
      // A question that only asked for secrets becomes a delegated-access request.
      if (removed > 0 && fields.length === 0) {
        q = {
          ...q,
          type: "access",
          description: `${typeof q.description === "string" ? q.description + " " : ""}Please add DABR as a user instead of sharing a password or key. If a key is needed, we'll send you a secure way to share it.`,
        };
      }
      return {
        id: typeof q.id === "string" && q.id ? q.id : `q_${Date.now()}_${i}`,
        title: String(q.title).trim(),
        description: typeof q.description === "string" ? q.description : "",
        module: typeof q.module === "string" && q.module ? q.module : "core",
        type: QUESTION_TYPES.includes(q.type as (typeof QUESTION_TYPES)[number])
          ? (q.type as ProposedQuestion["type"])
          : "info",
        gate: QUESTION_GATES.includes(q.gate as (typeof QUESTION_GATES)[number])
          ? (q.gate as ProposedQuestion["gate"])
          : "access_compliance",
        fields:
          fields.length > 0
            ? fields
            : q.type === "access"
              ? []
              : [{ key: "answer", label: "Your answer", inputType: "textarea" }],
        ...(typeof q.prevents === "string" &&
        q.prevents.trim() &&
        !/^(none|null|n\/a|-)$/i.test(q.prevents.trim())
          ? { prevents: q.prevents.trim() }
          : {}),
        priority: q.priority === "should" ? ("should" as const) : ("must" as const),
        ...(typeof q.source_quote === "string" && q.source_quote.trim()
          ? { sourceQuote: q.source_quote.trim().slice(0, 300) }
          : typeof q.sourceQuote === "string" && q.sourceQuote.trim()
            ? { sourceQuote: q.sourceQuote.trim().slice(0, 300) }
            : {}),
      };
    });
}

/**
 * Keeps an AI citation only if it really appears in the document part and is
 * not just its title line (the AI's favourite fallback).
 */
export function verifiedQuote(quote: string, text: string): string | undefined {
  const squash = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  const q = squash(quote);
  if (q.length < 8 || /^(inferred|sow|transcript|preexisting qa)$/.test(q)) return undefined;
  const firstLine = squash(text.trim().split("\n")[0] ?? "");
  if (q === firstLine || (firstLine.includes(q) && q.length < 60)) return undefined;
  return squash(text).includes(q) ? quote.trim().slice(0, 300) : undefined;
}

export const extractChunkFn = createServerFn({ method: "POST" })
  .validator((input: ChunkExtractionInput) => input)
  .handler(async ({ data }: { data: ChunkExtractionInput }): Promise<ChunkExtractionResult> => {
    const prompt = `Document source: ${data.sourceLabel}\n\n${data.text}`;
    const { text: rawResponse, retries } = await callModel(prompt, EXTRACTION_SYSTEM_PROMPT(), {
      feature: "extraction",
    });

    const parsed =
      parseModelJson<{
        modules_detected?: unknown;
        facts?: unknown;
        proposed_questions?: unknown;
        contradictions?: unknown;
      }>(rawResponse) ?? {};

    const facts = (Array.isArray(parsed.facts) ? parsed.facts : [])
      .filter((f): f is Record<string, unknown> => Boolean(f) && typeof f === "object")
      .filter((f) => typeof f.key === "string" && f.value !== undefined && f.value !== null)
      .map((f): Record<string, unknown> & { value: string } => ({
        ...f,
        value: typeof f.value === "string" ? f.value : JSON.stringify(f.value),
      }))
      // "inferred", "not provided"...: the AI had nothing, so there is no fact.
      .filter((f) => !isPlaceholderValue(f.value as string))
      .map((f): Record<string, unknown> & { key: string; value: string } => ({
        ...f,
        key: canonicalFactKey(String(f.key)),
      }))
      .filter((f) => groundedUnknown(f.key, f.value, data.text))
      .map((f) => ({
        key: f.key,
        value: f.value as string,
        // The document is the source; the quote is kept only if it is really in it.
        source: data.sourceLabel,
        quote: verifiedQuote(
          typeof f.quote === "string" ? f.quote : typeof f.source === "string" ? f.source : "",
          data.text,
        ),
        confidence: (["high", "medium", "low"].includes(f.confidence as string)
          ? f.confidence
          : "low") as "high" | "medium" | "low",
      }));

    return {
      chunkIndex: data.chunkIndex,
      modules_detected: Array.isArray(parsed.modules_detected)
        ? parsed.modules_detected.filter((m): m is string => typeof m === "string")
        : [],
      facts,
      proposed_questions: sanitizeQuestions(parsed.proposed_questions),
      contradictions: Array.isArray(parsed.contradictions)
        ? (parsed.contradictions as ChunkExtractionResult["contradictions"])
        : [],
      rawResponse,
      retries,
    };
  });

export interface AdminChatMessage {
  role: "admin" | "ai";
  text: string;
}

export interface AdminChatInput {
  message: string;
  /** Earlier turns of this conversation, oldest first. */
  history?: AdminChatMessage[];
  currentQuestions: ProposedQuestion[];
  sowSummary: string;
  /** Active modules for this project. */
  modules?: string[];
  /** Confirmed facts already extracted/verified by Mahad. */
  confirmedFacts?: Array<{ key: string; value: string }>;
  /** Preset checklist titles the client is already asked, so the AI doesn't repeat them. */
  coveredTitles?: string[];
}

/** Changes the assistant suggests. Nothing is applied until the admin clicks Apply. */
export interface QuestionProposal {
  summary: string;
  add: ProposedQuestion[];
  update: Array<{ id: string; change: string; question: ProposedQuestion }>;
  remove: Array<{ id: string; reason: string }>;
}

const QUESTION_SHAPE = `{"title": string, "description": string, "module": "core"|"voice_ai"|"ai_chat"|"a2p"|"booking"|"website"|"domain"|"ghl_buildout", "type": "info"|"file"|"access"|"decision"|"approval", "gate": "access_compliance"|"kickoff"|"build"|"testing"|"go_live", "priority": "must"|"should", "prevents": string, "fields": [{"key": string, "label": string, "inputType": "text"|"tel"|"email"|"url"|"textarea"|"choice"|"group", "options"?: string[], "hint"?: string, "optional"?: boolean, "itemLabel"?: string, "subfields"?: [{"key": string, "label": string, "inputType": "text"|"tel"|"email"|"url"|"textarea"|"choice", "options"?: string[]}]}]}`;

const CHAT_SYSTEM_PROMPT = `You are a GoHighLevel onboarding expert helping an agency admin (Mahad) decide which questions his client answers during onboarding. You are a thinking partner first.

${DABR_ADMIN_CONTEXT}

Reply ONLY with valid JSON, no prose outside it, no markdown fences:
{"reply": string, "proposal": null | {"summary": string, "add": [QUESTION], "update": [{"id": string, "change": string, "question": QUESTION}], "remove": [{"id": string, "reason": string}]}}
QUESTION = ${QUESTION_SHAPE}

How to behave:
- DISCUSS FIRST. When Mahad asks something, thinks out loud, or asks for your opinion, answer in "reply" and set "proposal" to null. Give your recommendation and reasons, point out risks (A2P, access, integrations, loops, scope creep), and ask a clarifying question if something is unclear.
- Only include a "proposal" when Mahad clearly asks you to make, change, split, reword or remove questions, or agrees to something you suggested ("yes", "do it", "go ahead"). Mahad reviews it and applies it himself, so say in "reply" what you're proposing and that it's waiting for his OK.
- If the request is ambiguous, do NOT propose: ask what he means.
- "update" must use an existing question id and contain the full new version of that question; "change" says in a few words what changed. "remove" uses existing ids.
- Don't add anything already on the preset checklist.
- Questions are client-facing: clear, polite, plain English. Never ask for passwords, PINs, API keys or tokens: ask for delegated access, or who can create a key.
- Never propose a question that repeats one in "Current client questions" or the preset checklist, even worded differently (e.g. "A2P Registration Details" when the checklist has the A2P business details step). If Mahad asks for one that's already there, say which existing question covers it and offer to improve that one instead.
- A2P: the client gives business details only. DABR writes the messaging part (use cases, sample messages, opt-in/opt-out wording, routing): never ask the client for it.
- voice_ai is only an AI on PHONE CALLS. A chatbot / AI text assistant is ai_chat: no phone-line or call-transfer questions for it.
- If a question asks for two or more things, give each its own field. If details repeat (per location, per person), use one "group" field with "itemLabel" and "subfields".
- "reply" is plain text, short paragraphs or "- " bullet lines, no markdown headings.`;

function questionForPrompt(q: ProposedQuestion) {
  return {
    id: q.id,
    title: q.title,
    description: q.description,
    module: q.module,
    type: q.type,
    gate: q.gate,
    priority: q.priority,
    fields: q.fields.map((f) => ({
      label: f.label,
      inputType: f.inputType,
      ...(f.options?.length ? { options: f.options } : {}),
      ...(f.subfields?.length ? { subfields: f.subfields.map((s) => s.label) } : {}),
    })),
  };
}

export const adminQuestionChatFn = createServerFn({ method: "POST" })
  .validator((input: AdminChatInput) => input)
  .handler(async ({ data }: { data: AdminChatInput }) => {
    const history = (data.history ?? [])
      .slice(-12)
      .map((m) => `${m.role === "admin" ? "Mahad" : "You"}: ${m.text.slice(0, 1500)}`)
      .join("\n");
    const prompt = `Modules in scope: ${(data.modules ?? []).join(", ") || "(not set)"}
Confirmed facts so far: ${
      (data.confirmedFacts ?? []).length
        ? data
            .confirmedFacts!.slice(0, 40)
            .map((f) => `${f.key}=${f.value}`)
            .join("; ")
        : "(none)"
    }
Current client questions (JSON): ${JSON.stringify(data.currentQuestions.map(questionForPrompt)).slice(0, 14000)}
Already on the preset checklist (don't repeat these): ${JSON.stringify((data.coveredTitles ?? []).slice(0, 80))}
Scope, Q&A & transcript context: ${data.sowSummary.slice(0, 12000)}

Conversation so far:
${history || "(none)"}

Mahad: ${data.message.slice(0, 2000)}`;

    const res = await callModel(prompt, CHAT_SYSTEM_PROMPT, { feature: "question assistant" });
    const parsed = parseModelJson<{ reply?: unknown; proposal?: unknown }>(res.text);
    if (!parsed) {
      return {
        reply: "Sorry, the AI sent back something I couldn't read. Please try rephrasing.",
        proposal: null as QuestionProposal | null,
      };
    }

    const ids = new Set(data.currentQuestions.map((q) => q.id));
    const raw = (
      parsed.proposal && typeof parsed.proposal === "object" ? parsed.proposal : null
    ) as Record<string, unknown> | null;
    let proposal: QuestionProposal | null = null;
    if (raw) {
      const list = (v: unknown) => (Array.isArray(v) ? v : []) as Array<Record<string, unknown>>;
      const add = sanitizeQuestions(list(raw.add)).map((q) => ({ ...q, id: "" }));
      const update = list(raw.update)
        .filter((u) => typeof u.id === "string" && ids.has(u.id) && u.question)
        .flatMap((u) => {
          const [q] = sanitizeQuestions([u.question]);
          return q
            ? [
                {
                  id: u.id as string,
                  change: typeof u.change === "string" ? u.change : "",
                  question: { ...q, id: u.id as string },
                },
              ]
            : [];
        });
      const remove = list(raw.remove)
        .filter((r) => typeof r.id === "string" && ids.has(r.id))
        .map((r) => ({ id: r.id as string, reason: typeof r.reason === "string" ? r.reason : "" }));
      if (add.length || update.length || remove.length)
        proposal = {
          summary: typeof raw.summary === "string" ? raw.summary : "",
          add,
          update,
          remove,
        };
    }
    return {
      reply: typeof parsed.reply === "string" && parsed.reply ? parsed.reply : "OK.",
      proposal,
    };
  });
