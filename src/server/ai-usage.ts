import { getServiceSupabase } from "@/server/db";

/**
 * Records every AI call so the "AI usage" page can show how much of each
 * provider's limit is used. Stored in public.ai_calls (migration 003); until
 * that table exists, calls are kept in memory (lost when the server restarts).
 * Recording must never break or noticeably slow an AI call.
 */

export type AiFeature =
  | "extraction"
  | "switch scan"
  | "guide"
  | "client help"
  | "question assistant"
  | "question planner"
  | "web research"
  | "limit check"
  | "other";

export interface AiCallRecord {
  created_at: string;
  provider: "groq" | "gemini";
  model: string;
  feature: string | null;
  status: number;
  ok: boolean;
  tokens_in: number | null;
  tokens_out: number | null;
  rl_limit_requests: number | null;
  rl_remaining_requests: number | null;
  rl_reset_requests: string | null;
  rl_limit_tokens: number | null;
  rl_remaining_tokens: number | null;
  rl_reset_tokens: string | null;
}

const memory: AiCallRecord[] = [];
let tableMissing = false;
/** When the table was found missing/locked; it's tried again after a few minutes. */
let missingSince = 0;
const RETRY_MS = 5 * 60 * 1000;

export function usageStorage(): "database" | "memory" {
  // After a migration is run, the database is picked up again without a restart.
  if (tableMissing && Date.now() - missingSince > RETRY_MS) {
    tableMissing = false;
    permissionDenied = false;
  }
  return tableMissing ? "memory" : "database";
}

export function memoryCalls(): AiCallRecord[] {
  return memory;
}

export function markTableMissing() {
  tableMissing = true;
  missingSince = Date.now();
}

function isMissingTable(err: { code?: string; message?: string } | null): boolean {
  return (
    err?.code === "42P01" ||
    err?.code === "PGRST205" ||
    /could not find the table|relation .* does not exist/i.test(err?.message ?? "")
  );
}

/** The table exists but the server role may not use it (migration 004 not run). */
let permissionDenied = false;
export function usagePermissionDenied(): boolean {
  return permissionDenied;
}
function isPermissionDenied(err: { code?: string; message?: string } | null): boolean {
  return err?.code === "42501" || /permission denied/i.test(err?.message ?? "");
}
export function markPermissionDenied() {
  permissionDenied = true;
}

function num(h: Headers | undefined, name: string): number | null {
  const v = h?.get(name);
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export async function recordAiCall(input: {
  provider: "groq" | "gemini";
  model: string;
  feature?: AiFeature;
  status: number;
  tokensIn?: number | null;
  tokensOut?: number | null;
  headers?: Headers;
}): Promise<void> {
  const h = input.provider === "groq" ? input.headers : undefined;
  const row: AiCallRecord = {
    created_at: new Date().toISOString(),
    provider: input.provider,
    model: input.model,
    feature: input.feature ?? "other",
    status: input.status,
    ok: input.status >= 200 && input.status < 300,
    tokens_in: input.tokensIn ?? null,
    tokens_out: input.tokensOut ?? null,
    rl_limit_requests: num(h, "x-ratelimit-limit-requests"),
    rl_remaining_requests: num(h, "x-ratelimit-remaining-requests"),
    rl_reset_requests: h?.get("x-ratelimit-reset-requests") ?? null,
    rl_limit_tokens: num(h, "x-ratelimit-limit-tokens"),
    rl_remaining_tokens: num(h, "x-ratelimit-remaining-tokens"),
    rl_reset_tokens: h?.get("x-ratelimit-reset-tokens") ?? null,
  };
  memory.push(row);
  if (memory.length > 2000) memory.splice(0, memory.length - 2000);
  if (usageStorage() === "memory") return;
  try {
    const { error } = await getServiceSupabase().from("ai_calls").insert(row);
    if (error) {
      if (isMissingTable(error)) markTableMissing();
      else if (isPermissionDenied(error)) {
        // Fall back to memory instead of warning on every call.
        permissionDenied = true;
        markTableMissing();
      } else console.warn("[ai usage] couldn't record a call:", error.message);
    }
  } catch {
    // No database config, network error...: the in-memory copy is enough.
  }
}

export { isMissingTable, isPermissionDenied };
