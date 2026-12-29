import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  assertNotArchived,
  getServiceSupabase,
  logEvent,
  recomputeProjectGates,
} from "@/server/db";
import { AUTOMATED_CHECKS } from "@/server/auto-checks";
import { isStuck } from "@/lib/types";
import { factsFromAnswer } from "@/lib/requirement-content";
import { planRequirements, type RequirementTemplate } from "@/lib/rulebook-engine";

/**
 * When Mahad verifies an answer that settles a rulebook fact (the booking
 * platform, a yes/no decision, the domain...), save it as a confirmed fact and
 * add any requirements it unlocks. Never removes anything.
 */
async function syncFactsAndRulebook(
  supabase: SupabaseClient,
  projectId: string,
  requirementId: string,
  templateKey: string | null,
): Promise<{ facts: string[]; added: string[] }> {
  if (!templateKey) return { facts: [], added: [] };
  const { data: ev } = await supabase
    .from("evidence")
    .select("payload")
    .eq("requirement_id", requirementId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const fields = ((ev?.payload as { fields?: Record<string, string> } | null)?.fields ??
    {}) as Record<string, string>;
  const updates = factsFromAnswer(templateKey, fields);
  if (updates.length === 0) return { facts: [], added: [] };

  const now = new Date().toISOString();
  for (const u of updates) {
    const { data: existing } = await supabase
      .from("facts")
      .select("id, version")
      .eq("project_id", projectId)
      .eq("fact_key", u.fact_key)
      .maybeSingle();
    const row = {
      value: u.value,
      source: "client",
      source_quote: "Client answer, verified by Mahad",
      confidence: "high",
      status: "confirmed",
      confirmed_by: "Mahad",
      confirmed_at: now,
      updated_at: now,
    };
    const { error } = existing
      ? await supabase
          .from("facts")
          .update({ ...row, version: ((existing.version as number) ?? 1) + 1 })
          .eq("id", existing.id)
      : await supabase
          .from("facts")
          .insert({ project_id: projectId, fact_key: u.fact_key, ...row });
    if (error) console.warn("[facts] sync failed", u.fact_key, error.message);
  }

  // Re-run the rulebook with the updated facts and add what's missing.
  const [{ data: modules }, { data: facts }, { data: templates }, { data: existingReqs }] =
    await Promise.all([
      supabase.from("project_modules").select("module_key").eq("project_id", projectId),
      supabase
        .from("facts")
        .select("fact_key, value")
        .eq("project_id", projectId)
        .eq("status", "confirmed"),
      supabase.from("requirement_templates").select("*"),
      supabase.from("requirements").select("template_key").eq("project_id", projectId),
    ]);
  const have = new Set((existingReqs ?? []).map((r) => r.template_key as string | null));
  const { included } = planRequirements(
    (templates ?? []) as RequirementTemplate[],
    (modules ?? []).map((m) => m.module_key as string),
    (facts ?? []).map((f) => ({ fact_key: f.fact_key as string, value: String(f.value ?? "") })),
  );
  // Only add what a FACT unlocked. Module-based templates added to the rulebook
  // later must not appear in older projects just because Mahad verified something.
  const conditionOf = new Map(
    ((templates ?? []) as RequirementTemplate[]).map((t) => [t.template_key, t.condition]),
  );
  const missing = included.filter((r) => {
    const cond = conditionOf.get(r.template_key) ?? "always";
    return !have.has(r.template_key) && cond !== "always" && !cond.startsWith("module");
  });
  if (missing.length > 0) {
    const { error } = await supabase.from("requirements").upsert(
      missing.map((r) => ({ project_id: projectId, ...r })),
      { onConflict: "project_id,template_key", ignoreDuplicates: true },
    );
    if (error) console.warn("[rulebook] adding unlocked requirements failed", error.message);
  }
  return { facts: updates.map((u) => u.fact_key), added: missing.map((r) => r.title) };
}

export { checkSameNumber, checkUrlLive } from "@/server/auto-checks";

const verifySchema = z
  .object({
    requirementId: z.string().uuid(),
    projectId: z.string().uuid(),
    action: z.enum(["verify", "reject", "waive", "reopen"]),
    reason: z.string().trim().max(2000).optional(),
  })
  .refine((d) => (d.action === "reject" || d.action === "waive" ? Boolean(d.reason) : true), {
    message: "A reason is required to send back or waive a requirement.",
  });

export type VerifyRequirementInput = z.input<typeof verifySchema>;

export async function verifyRequirementFn(input: { data: VerifyRequirementInput }) {
  const data = verifySchema.parse(input.data);
  const supabase = getServiceSupabase();
  const now = new Date().toISOString();
  await assertNotArchived(supabase, data.projectId);

  const { data: req, error: reqErr } = await supabase
    .from("requirements")
    .select("id, project_id, template_key, title")
    .eq("id", data.requirementId)
    .maybeSingle();
  if (reqErr) throw reqErr;
  if (!req || req.project_id !== data.projectId) throw new Error("Requirement not found.");

  // Replying to "I can't do this yet" returns the step too, but nothing was
  // checked, so it must not be recorded as a failed check.
  let isReply = false;
  if (data.action === "reject") {
    const { data: latest, error: evErr } = await supabase
      .from("evidence")
      .select("payload")
      .eq("requirement_id", data.requirementId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (evErr) throw evErr;
    isReply = isStuck(latest);
  }

  const updatePayload =
    data.action === "verify"
      ? { status: "verified", rejection_reason: null, waiver_reason: null, waived_by: null }
      : data.action === "reject"
        ? { status: "rejected", rejection_reason: data.reason }
        : data.action === "waive"
          ? { status: "waived", waiver_reason: data.reason, waived_by: "Mahad" }
          : { status: "requested", rejection_reason: null, waiver_reason: null, waived_by: null };

  const { error } = await supabase
    .from("requirements")
    .update({ ...updatePayload, updated_at: now })
    .eq("id", data.requirementId);
  if (error) throw error;

  // Record Mahad's manual checks (e.g. "access actually works") against the template.
  if ((data.action === "verify" || (data.action === "reject" && !isReply)) && req.template_key) {
    const { data: tpl } = await supabase
      .from("requirement_templates")
      .select("checks")
      .eq("template_key", req.template_key)
      .maybeSingle();
    const manual = ((tpl?.checks as string[] | null) ?? []).filter((c) => !AUTOMATED_CHECKS.has(c));
    if (manual.length > 0) {
      const { error: vErr } = await supabase.from("verifications").insert(
        manual.map((check_key) => ({
          requirement_id: data.requirementId,
          project_id: data.projectId,
          check_key,
          result: data.action === "verify" ? "pass" : "fail",
          message: data.action === "verify" ? "Confirmed by Mahad" : data.reason,
          verified_by: "Mahad",
        })),
      );
      if (vErr) console.warn("[verifications] insert failed", vErr.message);
    }
  }

  const synced =
    data.action === "verify"
      ? await syncFactsAndRulebook(supabase, data.projectId, data.requirementId, req.template_key)
      : { facts: [], added: [] };

  const progress = await recomputeProjectGates(supabase, data.projectId);
  const eventType = isReply ? "requirement_reply" : `requirement_${data.action}`;
  await logEvent(supabase, data.projectId, "Mahad", eventType, {
    requirement_id: data.requirementId,
    title: req.title,
    reason: data.reason ?? null,
    ...(synced.facts.length
      ? { facts_updated: synced.facts, requirements_added: synced.added }
      : {}),
  });

  return { ok: true, currentGate: progress.currentGate, added: synced.added };
}

const briefSchema = z.object({
  requirementId: z.string().uuid(),
  projectId: z.string().uuid(),
  description: z.string().trim().max(5000),
});

export type SetRequirementBriefInput = z.input<typeof briefSchema>;

/**
 * Sets what the client is asked to approve (a link to the script, the copy,
 * the handoff rules...). Approvals without it stay off the client's to-do list.
 */
export async function setRequirementBriefFn(input: { data: z.input<typeof briefSchema> }) {
  const data = briefSchema.parse(input.data);
  const supabase = getServiceSupabase();
  await assertNotArchived(supabase, data.projectId);
  const { data: req, error: reqErr } = await supabase
    .from("requirements")
    .select("id, project_id, title")
    .eq("id", data.requirementId)
    .maybeSingle();
  if (reqErr) throw reqErr;
  if (!req || req.project_id !== data.projectId) throw new Error("Requirement not found.");
  const { error } = await supabase
    .from("requirements")
    .update({ description: data.description || null, updated_at: new Date().toISOString() })
    .eq("id", data.requirementId);
  if (error) throw error;
  await logEvent(supabase, data.projectId, "Mahad", "requirement_brief_set", {
    requirement_id: data.requirementId,
    title: req.title,
  });
  return { ok: true };
}

export async function getAdminBoardDataFn() {
  const supabase = getServiceSupabase();
  const projects = await supabase
    .from("projects")
    .select("*")
    .order("created_at", { ascending: false });
  if (projects.error) throw projects.error;
  const all = projects.data ?? [];
  const active = all.filter((p) => !p.archived_at);
  // Archived projects are never loaded further, so they can't use up the
  // database's row limits and push out steps from active ones.
  const ids = active.map((p) => p.id as string);
  const [requirements, evidence, verifications, facts] = await Promise.all([
    supabase
      .from("requirements")
      .select("*")
      .in("project_id", ids)
      .order("created_at", { ascending: true }),
    supabase
      .from("evidence")
      .select("requirement_id, kind, payload, created_at")
      .in("project_id", ids)
      .order("created_at", { ascending: false })
      .limit(1000),
    supabase
      .from("verifications")
      .select("requirement_id, check_key, result, message, verified_by, created_at")
      .in("project_id", ids)
      .order("created_at", { ascending: false })
      .limit(1000),
    supabase
      .from("facts")
      .select("project_id, fact_key, value")
      .in("project_id", ids)
      .eq("status", "confirmed"),
  ]);
  if (requirements.error) throw requirements.error;
  return {
    projects: active,
    archived: all.filter((p) => p.archived_at),
    requirements: requirements.data ?? [],
    evidence: evidence.data ?? [],
    verifications: verifications.data ?? [],
    facts: (facts.data ?? []).map((f) => ({
      project_id: String(f.project_id),
      fact_key: String(f.fact_key),
      value: typeof f.value === "string" ? f.value : JSON.stringify(f.value ?? ""),
    })),
  };
}
