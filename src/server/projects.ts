import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { generateRequirementsFromTemplates, type RequirementTemplate } from "@/lib/rulebook-engine";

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

export interface CreateProjectFromFactsInput {
  projectName: string;
  modulesDetected: string[];
  facts: Array<{
    key: string;
    value: string;
    source: string;
    confidence: "high" | "medium" | "low";
    confirmed: boolean;
  }>;
}

export const createProjectAndGenerateRequirementsFn = createServerFn({
  method: "POST",
})
  .validator((input: CreateProjectFromFactsInput) => input)
  .handler(async ({ data }: { data: CreateProjectFromFactsInput }) => {
    const supabase = getServiceSupabase();

    // 1. Create project
    const { data: project, error: projErr } = await supabase
      .from("projects")
      .insert({
        name: data.projectName,
        client_business_name: data.projectName,
        status: "onboarding",
        current_gate: "access_compliance",
      })
      .select()
      .single();

    if (projErr) throw projErr;

    // 2. Insert confirmed facts
    const confirmedFacts = data.facts.filter((f) => f.confirmed);
    if (confirmedFacts.length > 0) {
      const { error: factsErr } = await supabase.from("facts").insert(
        confirmedFacts.map((f) => ({
          project_id: project.id,
          fact_key: f.key,
          value: f.value,
          source: [
            "sow",
            "transcript",
            "preexisting_qa",
            "client",
            "team",
            "verification",
          ].includes(f.source)
            ? f.source
            : "inferred",
          confidence: f.confidence,
          status: "confirmed",
          confirmed_by: "Mahad",
          confirmed_at: new Date().toISOString(),
        })),
      );
      if (factsErr) throw factsErr;
    }

    // 3. Load requirement templates from Supabase
    const { data: templates, error: tplErr } = await supabase
      .from("requirement_templates")
      .select("*");

    if (tplErr) throw tplErr;

    // 4. Generate requirements idempotently
    const generated = generateRequirementsFromTemplates(
      (templates ?? []) as RequirementTemplate[],
      data.modulesDetected,
      confirmedFacts.map((f) => ({ fact_key: f.key, value: f.value })),
    );

    if (generated.length > 0) {
      const { error: reqErr } = await supabase.from("requirements").upsert(
        generated.map((r) => ({
          project_id: project.id,
          ...r,
        })),
        { onConflict: "project_id,template_key" },
      );
      if (reqErr) throw reqErr;
    }

    // 5. Initialize gates
    const gateKeys = ["access_compliance", "kickoff", "build", "testing", "go_live"];
    await supabase.from("gates").upsert(
      gateKeys.map((g, idx) => ({
        project_id: project.id,
        gate_key: g,
        status: idx === 0 ? "open" : "locked",
        opened_at: idx === 0 ? new Date().toISOString() : null,
      })),
      { onConflict: "project_id,gate_key" },
    );

    return {
      projectId: project.id as string,
      requirementsCount: generated.length,
    };
  });

export const getProjectPortalDataFn = createServerFn({ method: "GET" })
  .validator((projectId: string) => projectId)
  .handler(async ({ data: projectId }: { data: string }) => {
    const supabase = getServiceSupabase();

    const [{ data: project }, { data: requirements }, { data: gates }] = await Promise.all([
      supabase.from("projects").select("*").eq("id", projectId).single(),
      supabase
        .from("requirements")
        .select("*")
        .eq("project_id", projectId)
        .order("created_at", { ascending: true }),
      supabase.from("gates").select("*").eq("project_id", projectId),
    ]);

    return { project, requirements: requirements ?? [], gates: gates ?? [] };
  });

export interface SubmitRequirementInput {
  requirementId: string;
  projectId: string;
  kind: "file" | "url" | "text" | "access_grant" | "approval";
  value: string;
}

export const submitRequirementFn = createServerFn({ method: "POST" })
  .validator((input: SubmitRequirementInput) => input)
  .handler(async ({ data }: { data: SubmitRequirementInput }) => {
    const supabase = getServiceSupabase();

    await supabase.from("evidence").insert({
      requirement_id: data.requirementId,
      project_id: data.projectId,
      kind: data.kind,
      payload: { value: data.value },
    });

    const nextStatus = data.kind === "approval" ? "verified" : "submitted";

    const { error } = await supabase
      .from("requirements")
      .update({
        status: nextStatus,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.requirementId);

    if (error) throw error;
    return { status: nextStatus };
  });
