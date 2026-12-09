import { createServerFn } from "@tanstack/react-start";

export interface ChunkExtractionInput {
  chunkIndex: number;
  text: string;
  sourceLabel: "sow" | "transcript" | "preexisting_qa";
}

export interface ProposedQuestionField {
  key: string;
  label: string;
  inputType: "text" | "tel" | "email" | "url" | "textarea";
}

export interface ProposedQuestion {
  id: string;
  title: string;
  description: string;
  module: string;
  type: "info" | "file" | "access" | "decision" | "approval";
  gate: "access_compliance" | "kickoff" | "testing" | "go_live";
  fields: ProposedQuestionField[];
}

export interface ChunkExtractionResult {
  chunkIndex: number;
  modules_detected: string[];
  facts: Array<{
    key: string;
    value: string;
    source: string;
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

const EXTRACTION_SYSTEM_PROMPT = `You are extracting structured facts AND generating professional client onboarding questions from part of a client onboarding document (Scope of Work, Q&A, or transcript). Return ONLY valid JSON, no prose, no markdown fences.
Return this exact shape:
{
  "modules_detected": ["website"|"voice_ai"|"ghl_buildout"|"booking"|"a2p"|"domain"],
  "facts": [{"key": string, "value": string, "source": string, "confidence": "high"|"medium"|"low"}],
  "proposed_questions": [
    {
      "id": string,
      "title": string,
      "description": string,
      "module": string,
      "type": "info"|"file"|"access"|"decision"|"approval",
      "gate": "access_compliance"|"kickoff"|"testing"|"go_live",
      "fields": [{"key": string, "label": string, "inputType": "text"|"tel"|"email"|"url"|"textarea"}]
    }
  ],
  "contradictions": [{"source_a": string, "source_b": string, "description": string}]
}

Rules:
- For proposed_questions: inspect the specific software, platforms, and workflows mentioned (e.g. Mindbody, Yardi, Gingr, Jane, Voice AI, GHL) and generate clear, polite, professional client-facing questions for any missing details or delegated access needed.
- Never lump multiple distinct answers into 1 box: if a question asks for 2+ things (e.g. Legal Name and Friendly/DBA Name, or AI Number and Fallback Number), provide separate entries in "fields".
- Only flag a contradiction if two sources give genuinely conflicting values for the same fact. Formatting differences ("9 to 5:30" vs "9:00 AM - 5:30 PM", "Scarsdale, Rye" vs "Scarsdale and Rye") are NOT contradictions.
- If you cite a source, it must be a literal quote OR a section header that actually appears in the input. If you're unsure, use "inferred" as the source. Do NOT invent section names.
- If a field is not mentioned in this chunk, return [].`;

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function callGeminiWithBackoff(
  prompt: string,
  apiKey: string,
): Promise<{ text: string; retries: number }> {
  const models = [
    "gemini-flash-latest",
    "gemini-3-flash-preview",
    "gemini-3.1-flash-lite-preview",
    "gemini-2.5-flash-lite",
  ];
  const delays = [1500, 3000];
  let retries = 0;

  for (const model of models) {
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(30000),
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [{ text: `${EXTRACTION_SYSTEM_PROMPT}\n\n---\n\n${prompt}` }],
              },
            ],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: "application/json",
            },
          }),
        },
      );

      if (res.ok) {
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
        return { text, retries };
      }

      if (res.status === 400) {
        const errText = await res.text();
        throw new Error(`Gemini 400 Bad Request: ${errText}`);
      }

      if (res.status === 404) {
        // Try next model immediately
        break;
      }

      if (attempt < delays.length) {
        retries++;
        await sleep(delays[attempt]);
      } else {
        throw new Error(`Gemini failed after ${retries} retries (status ${res.status})`);
      }
    }
  }

  throw new Error("All Gemini models returned 404. Check your GEMINI_API_KEY.");
}

async function callGroqFallback(
  prompt: string,
  apiKey: string,
): Promise<{ text: string; retries: number }> {
  const models = ["openai/gpt-oss-20b", "qwen/qwen3.8-27b", "openai/gpt-oss-120b"];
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
              { role: "system", content: EXTRACTION_SYSTEM_PROMPT },
              { role: "user", content: prompt },
            ],
          }),
        });
        if (res.ok) {
          const data = await res.json();
          return { text: data?.choices?.[0]?.message?.content ?? "{}", retries };
        }
        if (res.status === 404 || res.status === 400) break;
        if (attempt < backoff.length) {
          retries++;
          await sleep(backoff[attempt]);
          continue;
        }
        break;
      } catch {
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

export const extractChunkFn = createServerFn({ method: "POST" })
  .validator((input: ChunkExtractionInput) => input)
  .handler(async ({ data }: { data: ChunkExtractionInput }): Promise<ChunkExtractionResult> => {
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
      ?.env;
    const geminiKey = env?.GEMINI_API_KEY;
    const groqKey = env?.GROQ_API_KEY;
    if (!geminiKey && !groqKey) {
      throw new Error("Neither GEMINI_API_KEY nor GROQ_API_KEY is configured on the server");
    }

    const prompt = `Document source: ${data.sourceLabel}\n\n${data.text}`;
    let rawResponse = "{}";
    let retries = 0;

    if (groqKey) {
      try {
        const res = await callGroqFallback(prompt, groqKey);
        rawResponse = res.text;
        retries = res.retries;
      } catch (err) {
        if (!geminiKey) throw err;
        const res = await callGeminiWithBackoff(prompt, geminiKey);
        rawResponse = res.text;
        retries = res.retries + 1;
      }
    } else if (geminiKey) {
      const res = await callGeminiWithBackoff(prompt, geminiKey);
      rawResponse = res.text;
      retries = res.retries;
    }

    let parsed: {
      modules_detected?: string[];
      facts?: ChunkExtractionResult["facts"];
      proposed_questions?: ProposedQuestion[];
      contradictions?: ChunkExtractionResult["contradictions"];
    } = {};

    try {
      const cleaned = rawResponse
        .replace(/^```json\s*/i, "")
        .replace(/```$/i, "")
        .trim();
      parsed = JSON.parse(cleaned);
    } catch {
      parsed = { modules_detected: [], facts: [], proposed_questions: [], contradictions: [] };
    }

    return {
      chunkIndex: data.chunkIndex,
      modules_detected: parsed.modules_detected ?? [],
      facts: parsed.facts ?? [],
      proposed_questions: parsed.proposed_questions ?? [],
      contradictions: parsed.contradictions ?? [],
      rawResponse,
      retries,
    };
  });

export interface AdminChatInput {
  message: string;
  currentQuestions: ProposedQuestion[];
  sowSummary: string;
}

export const adminQuestionChatFn = createServerFn({ method: "POST" })
  .validator((input: AdminChatInput) => input)
  .handler(async ({ data }: { data: AdminChatInput }) => {
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
      ?.env;
    const groqKey = env?.GROQ_API_KEY;
    const geminiKey = env?.GEMINI_API_KEY;
    const prompt = `You are helping an agency admin (Mahad) refine client onboarding questions.
Current questions: ${JSON.stringify(data.currentQuestions.map((q) => ({ id: q.id, title: q.title, module: q.module })))}
SoW context: ${data.sowSummary.slice(0, 2000)}

Admin request: ${data.message}

Return ONLY valid JSON: {"reply": string, "new_questions": ProposedQuestion[]}`;

    if (groqKey) {
      const res = await callGroqFallback(prompt, groqKey);
      return JSON.parse(res.text) as { reply: string; new_questions?: ProposedQuestion[] };
    }
    if (geminiKey) {
      const res = await callGeminiWithBackoff(prompt, geminiKey);
      return JSON.parse(res.text) as { reply: string; new_questions?: ProposedQuestion[] };
    }
    throw new Error("No AI key configured");
  });
