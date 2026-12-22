/**
 * Server-only: calls the AI models (Groq, Gemini) with the API keys and logs
 * usage. Lives under src/server/ so it can never be bundled into the browser.
 */
import { getEnv } from "@/server/db";
import { recordAiCall, type AiFeature } from "@/server/ai-usage";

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
