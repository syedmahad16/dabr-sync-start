import { createServerFn } from "@tanstack/react-start";
import { getEnv, getServiceSupabase } from "@/server/db";
import {
  isMissingTable,
  isPermissionDenied,
  markPermissionDenied,
  markTableMissing,
  usagePermissionDenied,
  memoryCalls,
  recordAiCall,
  usageStorage,
  type AiCallRecord,
} from "@/server/ai-usage";
import { GEMINI_MODELS, GROQ_MODELS } from "@/server/extract";

/** Gemini's daily quotas reset at midnight Pacific time; we use the same day for both providers. */
function pacificDayStart(now: Date): Date {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const secs = Number(parts.hour) * 3600 + Number(parts.minute) * 60 + Number(parts.second);
  return new Date(now.getTime() - secs * 1000 - now.getMilliseconds());
}

function pacificDay(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(
    new Date(iso),
  );
}

async function loadCalls(sinceIso: string): Promise<AiCallRecord[]> {
  if (usageStorage() === "database") {
    try {
      const { data, error } = await getServiceSupabase()
        .from("ai_calls")
        .select("*")
        .gte("created_at", sinceIso)
        .order("created_at", { ascending: false })
        .limit(5000);
      if (!error) return (data ?? []) as AiCallRecord[];
      if (isMissingTable(error)) markTableMissing();
      else if (isPermissionDenied(error)) {
        markPermissionDenied();
        markTableMissing();
      }
    } catch {
      // Fall through to memory.
    }
  }
  return memoryCalls().filter((c) => c.created_at >= sinceIso);
}

const tokens = (c: AiCallRecord) => (c.tokens_in ?? 0) + (c.tokens_out ?? 0);

export const getAiUsageFn = createServerFn({ method: "GET" }).handler(async () => {
  const now = new Date();
  const dayStart = pacificDayStart(now).toISOString();
  const weekAgo = new Date(now.getTime() - 7 * 86400000).toISOString();
  const calls = await loadCalls(weekAgo);
  const today = calls.filter((c) => c.created_at >= dayStart);
  const env = getEnv();

  const perModel = (provider: "groq" | "gemini", model: string) => {
    const mine = today.filter((c) => c.provider === provider && c.model === model);
    return {
      model,
      callsToday: mine.length,
      tokensToday: mine.reduce((n, c) => n + tokens(c), 0),
      errorsToday: mine.filter((c) => !c.ok).length,
      rateLimitedToday: mine.filter((c) => c.status === 429).length,
      lastRateLimitAt: mine.find((c) => c.status === 429)?.created_at ?? null,
    };
  };

  const groq = GROQ_MODELS.map((model) => {
    // Newest call with Groq's headers: its own count of what's left.
    const snap = calls.find(
      (c) => c.provider === "groq" && c.model === model && c.rl_limit_requests != null,
    );
    return {
      ...perModel("groq", model),
      snapshot: snap
        ? {
            at: snap.created_at,
            limitRequests: snap.rl_limit_requests,
            remainingRequests: snap.rl_remaining_requests,
            resetRequests: snap.rl_reset_requests,
            limitTokens: snap.rl_limit_tokens,
            remainingTokens: snap.rl_remaining_tokens,
            resetTokens: snap.rl_reset_tokens,
          }
        : null,
    };
  });
  const gemini = GEMINI_MODELS.map((model) => perModel("gemini", model));

  const featureMap = new Map<string, { calls: number; tokens: number }>();
  for (const c of today) {
    const f = featureMap.get(c.feature ?? "other") ?? { calls: 0, tokens: 0 };
    f.calls++;
    f.tokens += tokens(c);
    featureMap.set(c.feature ?? "other", f);
  }

  const dayMap = new Map<string, { groq: number; gemini: number; rateLimited: number }>();
  for (let i = 6; i >= 0; i--)
    dayMap.set(pacificDay(new Date(now.getTime() - i * 86400000).toISOString()), {
      groq: 0,
      gemini: 0,
      rateLimited: 0,
    });
  for (const c of calls) {
    const d = dayMap.get(pacificDay(c.created_at));
    if (!d) continue;
    d[c.provider]++;
    if (c.status === 429) d.rateLimited++;
  }

  return {
    storage: usageStorage(),
    /** "permission" = table exists but migration 004 (grants) hasn't been run. */
    storageProblem: usagePermissionDenied() ? ("permission" as const) : null,
    configured: { groq: Boolean(env.GROQ_API_KEY), gemini: Boolean(env.GEMINI_API_KEY) },
    dayStart,
    groq,
    gemini,
    features: [...featureMap.entries()]
      .map(([feature, v]) => ({ feature, ...v }))
      .sort((a, b) => b.calls - a.calls),
    days: [...dayMap.entries()].map(([day, v]) => ({ day, ...v })),
    recentErrors: calls
      .filter((c) => !c.ok)
      .slice(0, 8)
      .map((c) => ({
        at: c.created_at,
        provider: c.provider,
        model: c.model,
        feature: c.feature,
        status: c.status,
      })),
  };
});

/**
 * Asks each Groq model for one tiny reply, just to read the limits it reports.
 * Uses one request per model from the daily allowance.
 */
export const checkGroqLimitsFn = createServerFn({ method: "POST" }).handler(async () => {
  const key = getEnv().GROQ_API_KEY;
  if (!key) throw new Error("GROQ_API_KEY isn't set on the server");
  let checked = 0;
  for (const model of GROQ_MODELS) {
    try {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          model,
          max_tokens: 16,
          messages: [{ role: "user", content: "Reply with OK." }],
        }),
      });
      const data = res.ok ? await res.json().catch(() => null) : null;
      await recordAiCall({
        provider: "groq",
        model,
        feature: "limit check",
        status: res.status,
        headers: res.headers,
        tokensIn: data?.usage?.prompt_tokens ?? null,
        tokensOut: data?.usage?.completion_tokens ?? null,
      });
      checked++;
    } catch {
      await recordAiCall({ provider: "groq", model, feature: "limit check", status: 0 });
    }
  }
  return { checked };
});
