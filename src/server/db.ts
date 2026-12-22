import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { computeProgress, GATE_ORDER } from "@/lib/domain";

export function getEnv(): Record<string, string | undefined> {
  return (
    (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
  );
}

export function getServiceSupabase(): SupabaseClient {
  const env = getEnv();
  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      "Supabase server credentials are not configured (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)",
    );
  }
  return createClient(url, key, { auth: { persistSession: false } });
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
