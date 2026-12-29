import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { computeProgress, GATE_ORDER } from "@/lib/domain";

export function getEnv(): Record<string, string | undefined> {
  return (
    (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
  );
}

/**
 * The platform reserves SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY for its own
 * managed backend and injects placeholder values under those names, so this
 * project's own Supabase project is configured under DABR_* instead.
 */
export function getServiceSupabase(): SupabaseClient {
  const env = getEnv();
  const url = env.DABR_SUPABASE_URL || env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  const key = env.DABR_SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      "Supabase server credentials are not configured (DABR_SUPABASE_URL, DABR_SUPABASE_SERVICE_ROLE_KEY)",
    );
  }
  const baseUrl = normalizeSupabaseUrl(url);
  const serviceKey = key.trim();
  // Only reject values that cannot be a key at all (placeholder text, empty).
  if (/[<>]/.test(serviceKey) || serviceKey.length < 20 || /\s/.test(serviceKey)) {
    throw new Error(
      "DABR_SUPABASE_SERVICE_ROLE_KEY does not look like a key. Copy the service_role key from Supabase → Project Settings → API.",
    );
  }
  return createClient(baseUrl, serviceKey, { auth: { persistSession: false } });
}

/**
 * supabase-js appends "rest/v1" to the base URL, so a value copied from the
 * dashboard's REST endpoint (…/rest/v1) or one with a trailing slash produces a
 * doubled path and PostgREST answers PGRST125 "Invalid path specified".
 */
export function normalizeSupabaseUrl(raw: string): string {
  // Tolerate a value pasted with quotes, whitespace or without a scheme.
  let url = raw
    .trim()
    .replace(/^["'`]|["'`]$/g, "")
    .trim();

  if (/[<>]/.test(url)) {
    throw new Error(
      "DABR_SUPABASE_URL still contains placeholder text. Paste your real Project URL from Supabase → Project Settings → API.",
    );
  }
  if (/^postgres(ql)?:\/\//i.test(url)) {
    throw new Error(
      "DABR_SUPABASE_URL holds a Postgres connection string. Use the project API URL instead: https://<project-ref>.supabase.co",
    );
  }
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;

  url = url
    .replace(/\/+$/, "")
    .replace(/\/rest\/v1$/i, "")
    .replace(/\/+$/, "");

  try {
    const parsed = new URL(url);
    if (!parsed.hostname.includes(".")) throw new Error("hostname has no dot");
  } catch {
    // Report only the shape of the value, never the value itself.
    throw new Error(
      `DABR_SUPABASE_URL is not a valid URL (length ${raw.trim().length}, has scheme: ${/^https?:\/\//i.test(raw.trim())}). Expected https://<project-ref>.supabase.co`,
    );
  }
  return url;
}

/** Postgres/PostgREST error codes for "column/table does not exist". */
export function isMissingColumnError(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null;
  return (
    e?.code === "42703" ||
    e?.code === "PGRST204" ||
    /column .* does not exist|Could not find the .* column/i.test(e?.message ?? "")
  );
}

/** Stops changes to an archived project. Clients get wording without internals. */
export async function assertNotArchived(
  supabase: SupabaseClient,
  projectId: string,
  message = "This onboarding is archived. Restore it first.",
) {
  // select("*") so this still works before migration 007 adds the column.
  const { data, error } = await supabase
    .from("projects")
    .select("*")
    .eq("id", projectId)
    .maybeSingle();
  if (error) throw error;
  if (data?.archived_at) throw new Error(message);
}

export const NOT_AVAILABLE_MESSAGE =
  "This onboarding isn't available right now. Please contact DABR.";

export async function logEvent(
  supabase: SupabaseClient,
  projectId: string,
  actor: string,
  eventType: string,
  payload: Record<string, unknown> = {},
) {
  // The audit log must never break the main action.
  const { error } = await supabase
    .from("events")
    .insert({ project_id: projectId, actor, event_type: eventType, payload });
  if (error) console.warn("[events] failed to log", eventType, error.message);
}

/**
 * Recomputes gate state from requirement statuses (feature-scoped).
 * Runs after every change, so a rejection re-opens a gate that had passed.
 */
export async function recomputeProjectGates(supabase: SupabaseClient, projectId: string) {
  const [{ data: reqs, error: reqErr }, { data: gates }] = await Promise.all([
    supabase
      .from("requirements")
      .select("id, gate, blocks, status, owner")
      .eq("project_id", projectId),
    supabase
      .from("gates")
      .select("gate_key, status, opened_at, passed_at")
      .eq("project_id", projectId),
  ]);
  if (reqErr) throw reqErr;

  const progress = computeProgress(reqs ?? []);
  const now = new Date().toISOString();
  const existing = new Map((gates ?? []).map((g) => [g.gate_key as string, g]));

  const rows = GATE_ORDER.map((g) => {
    const status = progress.gateStatus[g];
    const prev = existing.get(g);
    return {
      project_id: projectId,
      gate_key: g,
      status,
      opened_at: status === "locked" ? null : (prev?.opened_at ?? now),
      passed_at: status === "passed" ? (prev?.status === "passed" ? prev.passed_at : now) : null,
    };
  });

  const { error: gateErr } = await supabase
    .from("gates")
    .upsert(rows, { onConflict: "project_id,gate_key" });
  if (gateErr) throw gateErr;

  const { error: projErr } = await supabase
    .from("projects")
    .update({
      current_gate: progress.currentGate,
      status: progress.allClear
        ? "live"
        : progress.currentGate === "build"
          ? "building"
          : progress.currentGate === "testing" || progress.currentGate === "go_live"
            ? "testing"
            : "onboarding",
      updated_at: now,
    })
    .eq("id", projectId);
  if (projErr) throw projErr;

  return progress;
}
