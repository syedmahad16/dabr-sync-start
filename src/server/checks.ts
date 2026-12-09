import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";

function getServiceSupabase() {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    ?.env;
  const url = env?.VITE_SUPABASE_URL;
  const key = env?.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Supabase server credentials are not configured");
  }
  return createClient(url, key);
}

export function checkSameNumber(aiNumber: string, fallbackNumber: string) {
  const norm = (s: string) => s.replace(/\D/g, "");
  const a = norm(aiNumber);
  const b = norm(fallbackNumber);
  if (!a || !b) {
    return {
      result: "warn" as const,
      message: "One of the phone numbers is missing.",
    };
  }
  if (a === b) {
    return {
      result: "fail" as const,
      message:
        "The AI number and the human fallback are the same. Calls will loop. Please provide a different fallback number.",
    };
  }
  return { result: "pass" as const, message: "AI and fallback numbers differ." };
}

export async function checkUrlLive(url: string) {
  try {
    const res = await fetch(url, { method: "GET", signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      return { result: "pass" as const, message: `URL resolved (${res.status}).` };
    }
    return {
      result: "fail" as const,
      message: `The link you provided isn't loading (HTTP ${res.status}). Please check it: ${url}`,
    };
  } catch {
    return {
      result: "fail" as const,
      message: `The link you provided isn't loading (timeout or unreachable). Please check it: ${url}`,
    };
  }
}

export interface VerifyRequirementInput {
  requirementId: string;
  projectId: string;
  action: "verify" | "reject" | "waive";
  reason?: string;
}

export const verifyRequirementFn = createServerFn({ method: "POST" })
  .validator((input: VerifyRequirementInput) => input)
  .handler(async ({ data }: { data: VerifyRequirementInput }) => {
    const supabase = getServiceSupabase();

    const updatePayload =
      data.action === "verify"
        ? { status: "verified", rejection_reason: null, updated_at: new Date().toISOString() }
        : data.action === "reject"
          ? {
              status: "rejected",
              rejection_reason: data.reason || "Did not pass verification.",
              updated_at: new Date().toISOString(),
            }
          : {
              status: "waived",
              waiver_reason: data.reason || "Waived by Mahad",
              waived_by: "Mahad",
              updated_at: new Date().toISOString(),
            };

    const { error } = await supabase
      .from("requirements")
      .update(updatePayload)
      .eq("id", data.requirementId);

    if (error) throw error;

    // Recompute gate advancement
    const gateOrder = ["access_compliance", "kickoff", "build", "testing", "go_live"];
    const { data: reqs } = await supabase
      .from("requirements")
      .select("gate, status")
      .eq("project_id", data.projectId);

    let currentGate = "access_compliance";
    for (let i = 0; i < gateOrder.length; i++) {
      const g = gateOrder[i];
      const gateReqs = (reqs ?? []).filter((r) => r.gate === g);
      const allClear =
        gateReqs.length === 0 ||
        gateReqs.every((r) => r.status === "verified" || r.status === "waived");

      if (allClear) {
        await supabase
          .from("gates")
          .update({ status: "passed", passed_at: new Date().toISOString() })
          .eq("project_id", data.projectId)
          .eq("gate_key", g);

        if (i + 1 < gateOrder.length) {
          currentGate = gateOrder[i + 1];
          await supabase
            .from("gates")
            .update({ status: "open", opened_at: new Date().toISOString() })
            .eq("project_id", data.projectId)
            .eq("gate_key", currentGate);
        }
      } else {
        currentGate = g;
        break;
      }
    }

    await supabase
      .from("projects")
      .update({ current_gate: currentGate, updated_at: new Date().toISOString() })
      .eq("id", data.projectId);

    return { ok: true, currentGate };
  });

export const getAdminBoardDataFn = createServerFn({ method: "GET" }).handler(async () => {
  const supabase = getServiceSupabase();
  const [{ data: projects }, { data: requirements }] = await Promise.all([
    supabase.from("projects").select("*").order("created_at", { ascending: false }),
    supabase.from("requirements").select("*").order("created_at", { ascending: true }),
  ]);
  return { projects: projects ?? [], requirements: requirements ?? [] };
});
