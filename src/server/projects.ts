import { z } from "zod";
import {
  planRequirements,
  resolveActiveModules,
  type RequirementTemplate,
} from "@/lib/rulebook-engine";
import { FACT_CATALOG, isPlaceholderValue, RULEBOOK_SWITCHES } from "@/lib/fact-catalog";
import { tierChanges, type Tier, type TierSnapshot } from "@/lib/tiers";
import { getTier } from "@/server/tiers";
import { MODULE_LABELS } from "@/lib/domain";
import {
  assertNotArchived,
  getServiceSupabase,
  isMissingColumnError,
  logEvent,
  NOT_AVAILABLE_MESSAGE,
  recomputeProjectGates,
} from "@/server/db";
import { detailsForPortal } from "@/server/business-details";
import { runAutoChecks } from "@/server/auto-checks";
import { buildPortalView } from "@/lib/portal-view";
import type { EvidenceRow, ProjectRow, RequirementRow, StepDraft } from "@/lib/types";
import { clientText } from "@/lib/client-brand";
import { listGuides } from "@/server/access-guides";
import { listAiOptions } from "@/server/ai-options";
import { clearDraft, draftsForPortal } from "@/server/drafts";
import { REQUIREMENT_CONTENT } from "@/lib/requirement-content";
import {
  coveredFromRequirements,
  coveringPreset,
  dedupeQuestions,
  fieldLabels,
} from "@/lib/question-dedupe";

const FACT_SOURCES = [
  "sow",
  "transcript",
  "preexisting_qa",
  "client",
  "team",
  "verification",
  "inferred",
];

/** Which client-facing feature a module's work holds up. */
const MODULE_TO_FEATURE: Record<string, string | null> = {
  core: null,
  voice_ai: "voice",
  ai_chat: "chat",
  a2p: "sms",
  website: "website",
  domain: "website",
  booking: "booking",
  ghl_buildout: "ghl",
};

const baseField = {
  key: z.string().min(1).max(80),
  label: z.string().min(1).max(300),
  options: z.array(z.string().max(200)).max(20).optional(),
  optional: z.boolean().optional(),
  hint: z.string().max(300).optional(),
};
const subFieldSchema = z.object({
  ...baseField,
  // Lists can't be nested: a "group" inside a group becomes a text box.
  inputType: z
    .enum(["text", "tel", "email", "url", "textarea", "choice", "group"])
    .transform((t) => (t === "group" ? "text" : t)),
});
const fieldSchema = z.object({
  ...baseField,
  inputType: z.enum(["text", "tel", "email", "url", "textarea", "choice", "group"]),
  itemLabel: z.string().max(60).optional(),
  subfields: z.array(subFieldSchema).max(15).optional(),
});

const questionSchema = z.object({
  id: z.string().max(120),
  title: z.string().min(1).max(300),
  description: z.string().max(2000).default(""),
  module: z.string().max(40).default("core"),
  type: z.enum(["info", "file", "access", "decision", "approval"]).catch("info"),
  gate: z
    .enum(["access_compliance", "kickoff", "build", "testing", "go_live"])
    .catch("access_compliance"),
  fields: z.array(fieldSchema).max(20).default([]),
});

const createSchema = z.object({
  projectName: z.string().trim().min(1, "Project name is required").max(200),
  modulesDetected: z.array(z.string().max(40)).max(20),
  facts: z
    .array(
      z.object({
        key: z.string().min(1).max(120),
        value: z.string().max(5000),
        source: z.string().max(40),
        quote: z.string().max(2000).optional(),
        confidence: z.enum(["high", "medium", "low"]),
        confirmed: z.boolean(),
      }),
    )
    .max(500),
  questions: z.array(questionSchema).max(100).default([]),
  /** Deliverables the question planner found, for the client's scope summary. */
  deliverables: z
    .array(z.object({ name: z.string().max(300), module: z.string().max(40) }))
    .max(60)
    .default([]),
  /** Set when the onboarding started from a tier. */
  tierId: z.string().uuid().optional(),
});

/**
 * What the client approves in "Confirm scope summary": the modules, the
 * deliverables and the key facts, so the approval means something.
 */
function buildScopeSummary(
  modules: string[],
  deliverables: Array<{ name: string; module: string }>,
  facts: Array<{ key: string; value: string }>,
  notIncluded: string[] = [],
): string {
  const labels = new Map(FACT_CATALOG.map((f) => [f.key, f.label]));
  const lines: string[] = [];
  const sold = modules.filter((m) => m !== "core");
  if (sold.length)
    lines.push(`What we're setting up: ${sold.map((m) => MODULE_LABELS[m] ?? m).join(", ")}.`);
  if (deliverables.length) {
    lines.push("", "Deliverables:");
    for (const d of deliverables) lines.push(`• ${d.name}`);
  }
  if (notIncluded.length) {
    lines.push("", "Not included:");
    for (const n of notIncluded) lines.push(`• ${n}`);
  }
  const show = [
    "core.locations",
    "core.deliverables",
    "booking.platform",
    "ghl.integration_source",
    "ghl.import_source",
    "domain.url",
    "payments.provider",
  ];
  const known = facts.filter((f) => show.includes(f.key) && f.value.trim());
  if (known.length) {
    lines.push("", "Details we have from you:");
    for (const f of known) lines.push(`• ${labels.get(f.key) ?? f.key}: ${f.value}`);
  }
  lines.push(
    "",
    "Anything not listed here is outside this project. If something is missing or wrong, say so in the notes box instead of approving.",
  );
  return lines.join("\n");
}

/** The project's own copy of its tier, with what staff changed for this client. */
function snapshotTier(tier: Tier, data: z.output<typeof createSchema>): TierSnapshot {
  const switches = Object.fromEntries(
    data.facts
      .filter(
        (f) => f.confirmed && f.value.trim() && RULEBOOK_SWITCHES.some((s) => s.key === f.key),
      )
      .map((f) => [f.key, f.value.trim()]),
  );
  const { name, modules, deliverables, not_included } = tier;
  return {
    name,
    modules,
    switches: tier.switches,
    deliverables,
    not_included,
    changes: tierChanges(
      tier,
      {
        modules: data.modulesDetected,
        switches,
        deliverables: data.deliverables.map((d) => d.name),
      },
      (m) => MODULE_LABELS[m] ?? m,
    ),
  };
}

export type CreateProjectFromFactsInput = z.input<typeof createSchema>;

export async function createProjectAndGenerateRequirementsFn(input: {
  data: CreateProjectFromFactsInput;
}) {
  const data = createSchema.parse(input.data);
  const supabase = getServiceSupabase();
  const warnings: string[] = [];

  const tier = data.tierId ? await getTier(data.tierId) : null;
  if (data.tierId && !tier) throw new Error("That tier no longer exists. Please choose another.");

  // 1. Create the client and its project
  const { data: client, error: clientErr } = await supabase
    .from("clients")
    .insert({ name: data.projectName })
    .select("id")
    .single();
  if (clientErr) throw clientErr;
  const { data: project, error: projErr } = await supabase
    .from("projects")
    .insert({
      client_id: client.id,
      name: data.projectName,
      client_business_name: data.projectName,
      status: "onboarding",
      current_gate: "access_compliance",
      ...(tier ? { tier_id: tier.id, tier_snapshot: snapshotTier(tier, data) } : {}),
    })
    .select()
    .single();
  if (projErr) {
    await supabase.from("clients").delete().eq("id", client.id); // don't leave an empty client
    throw projErr;
  }
  const projectId = project.id as string;

  // 2. Record which modules are in scope (incl. implied ones like a2p)
  const activeModules = Array.from(resolveActiveModules(data.modulesDetected));
  const { error: modErr } = await supabase.from("project_modules").upsert(
    activeModules
      .filter((m) => m in MODULE_TO_FEATURE)
      .map((m) => ({ project_id: projectId, module_key: m, enabled: true })),
    { onConflict: "project_id,module_key" },
  );
  if (modErr)
    warnings.push(
      /check constraint/i.test(modErr.message)
        ? "Modules were not saved: run supabase/migrations/005_ai_text_assistant.sql in the Supabase SQL editor (it adds the AI text assistant module)."
        : `Modules were not saved: ${modErr.message}`,
    );

  // 3. Insert confirmed facts, keeping the document they came from + the quote
  // Placeholders the AI sometimes returns ("inferred", "not provided") are never saved.
  const confirmedFacts = data.facts.filter(
    (f) => f.confirmed && f.value.trim() && !isPlaceholderValue(f.value),
  );
  if (confirmedFacts.length > 0) {
    const { error: factsErr } = await supabase.from("facts").insert(
      confirmedFacts.map((f) => ({
        project_id: projectId,
        fact_key: f.key,
        value: f.value,
        source: FACT_SOURCES.includes(f.source) ? f.source : "inferred",
        source_quote: f.quote || null,
        confidence: f.confidence,
        status: "confirmed",
        confirmed_by: "Mahad",
        confirmed_at: new Date().toISOString(),
      })),
    );
    if (factsErr) throw factsErr;
  }

  // 4. Rulebook requirements
  const { data: templates, error: tplErr } = await supabase
    .from("requirement_templates")
    .select("*");
  if (tplErr) throw tplErr;

  const { included: generated, skipped } = planRequirements(
    (templates ?? []) as RequirementTemplate[],
    data.modulesDetected,
    confirmedFacts.map((f) => ({ fact_key: f.key, value: f.value })),
  );
  if (
    activeModules.includes("ai_chat") &&
    !(templates ?? []).some((t) => String(t.template_key).startsWith("chat."))
  )
    warnings.push(
      "The AI text assistant steps aren't in the database yet: run supabase/migrations/005_ai_text_assistant.sql before creating projects with the AI text assistant.",
    );

  if (generated.length > 0) {
    const { error: reqErr } = await supabase.from("requirements").upsert(
      generated.map((r) => ({ project_id: projectId, ...r })),
      { onConflict: "project_id,template_key" },
    );
    if (reqErr) throw reqErr;
  }

  // Give the scope approval something to approve. Needs migration 001's
  // description column; without it the portal shows the standard text.
  const fees = confirmedFacts.find((f) => f.key === "core.fees")?.value;
  const descriptions: Array<[string, string]> = [
    [
      "core.scope_confirm",
      buildScopeSummary(
        activeModules,
        data.deliverables,
        confirmedFacts.map((f) => ({ key: f.key, value: f.value })),
        tier?.not_included,
      ),
    ],
  ];
  if (fees)
    descriptions.push([
      "core.fees_ack",
      `Your agreement: ${fees}\n\nOn top of that, usage is billed at cost: phone numbers and minutes, text message segments and carrier (A2P) fees, email sending, and any third-party software you keep. Carrier fees are set by the carriers, not DABR.`,
    ]);
  for (const [key, description] of descriptions) {
    const { error } = await supabase
      .from("requirements")
      .update({ description })
      .eq("project_id", projectId)
      .eq("template_key", key);
    if (error && !isMissingColumnError(error))
      warnings.push(`Couldn't save the ${key} summary: ${error.message}`);
  }

  // 5. Custom / AI-proposed questions Mahad kept, with their separate fields
  // Last check, whatever added them (first read, plan, assistant, by hand):
  // a question the checklist already asks, or that repeats another question,
  // is left out so the client is never asked the same thing twice.
  const tplByKey = new Map(
    ((templates ?? []) as RequirementTemplate[]).map((t) => [t.template_key, t]),
  );
  const checklist = [
    ...coveredFromRequirements(generated),
    ...skipped.map((s) => {
      const t = tplByKey.get(s.template_key);
      return {
        title: s.title,
        module: t?.module ?? "core",
        owner: "client" as const,
        gate: t?.gate,
        fields: fieldLabels(REQUIREMENT_CONTENT[s.template_key]?.fields),
        covers: REQUIREMENT_CONTENT[s.template_key]?.covers ?? [],
      };
    }),
  ];
  const leftOut: Array<{ title: string; reason: string }> = [];
  const notOnChecklist = data.questions.filter((q) => {
    const c = coveringPreset(q, checklist);
    if (c) leftOut.push({ title: q.title, reason: `Already asked by "${c.title}"` });
    return !c;
  });
  const uniqueQuestions = dedupeQuestions(notOnChecklist);
  for (const q of notOnChecklist)
    if (!uniqueQuestions.includes(q))
      leftOut.push({ title: q.title, reason: "Repeats another question in this onboarding" });
  if (leftOut.length)
    warnings.push(
      `Left out ${leftOut.length} repeat question${leftOut.length === 1 ? "" : "s"}: ${leftOut
        .map((x) => `"${x.title}" (${x.reason})`)
        .join("; ")}.`,
    );

  let questionsSaved = 0;
  if (uniqueQuestions.length > 0) {
    const rows = uniqueQuestions.map((q) => ({
      project_id: projectId,
      template_key: null,
      module: q.module,
      title: q.title,
      description: q.description || null,
      fields: q.fields,
      source: "custom",
      type: q.type,
      owner: "client",
      gate: q.gate,
      blocks: MODULE_TO_FEATURE[q.module] ?? null,
      status: "requested",
      due_at: new Date(Date.now() + 3 * 86_400_000).toISOString(),
    }));
    const { error: qErr } = await supabase.from("requirements").insert(rows);
    if (qErr) {
      const needsMigration =
        isMissingColumnError(qErr) || (qErr as { code?: string }).code === "23502";
      warnings.push(
        needsMigration
          ? "Custom questions were not saved: run supabase/migrations/001_custom_questions.sql in the Supabase SQL editor first."
          : `Custom questions were not saved: ${qErr.message}`,
      );
    } else {
      questionsSaved = rows.length;
    }
  }

  // 6. Gates, computed from the requirements we just created
  await recomputeProjectGates(supabase, projectId);
  await logEvent(supabase, projectId, "Mahad", "project_created", {
    modules: activeModules,
    ...(tier ? { tier: tier.name } : {}),
    facts: confirmedFacts.length,
    requirements: generated.length,
    custom_questions: questionsSaved,
    skipped,
    repeat_questions_left_out: leftOut,
  });

  return {
    projectId,
    requirementsCount: generated.length + questionsSaved,
    customQuestionsSaved: questionsSaved,
    skipped,
    warnings,
  };
}

const projectIdSchema = z.string().uuid("Invalid project link");

/** Facts the client portal may use to pre-fill answers (the client's own details). */
const PREFILL_FACT_KEYS = [
  "core.contact_name",
  "core.contact_email",
  "core.contact_phone",
  "core.business_name",
  "a2p.legal_name",
  "a2p.dba",
  "a2p.ein_number",
  "domain.url",
  "booking.platform",
];

export async function getProjectPortalDataFn(input: { data: string; userId: string }) {
  const projectId = projectIdSchema.parse(input.data);
  const supabase = getServiceSupabase();

  const [project, requirements, evidence, facts] = await Promise.all([
    supabase.from("projects").select("*").eq("id", projectId).maybeSingle(),
    supabase
      .from("requirements")
      .select("*")
      .eq("project_id", projectId)
      .order("created_at", { ascending: true }),
    supabase
      .from("evidence")
      .select("requirement_id, kind, payload, created_at")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false }),
    // Only the facts the portal uses to pre-fill answers.
    supabase
      .from("facts")
      .select("fact_key, value")
      .eq("project_id", projectId)
      .eq("status", "confirmed")
      .in("fact_key", PREFILL_FACT_KEYS),
  ]);
  for (const r of [project, requirements, evidence, facts]) if (r.error) throw r.error;
  // An archived project gives nothing away, so there's nothing to look up.
  const open = project.data && !project.data.archived_at;
  const clientId = open ? (project.data.client_id as string | null) : null;
  const [details, options, guides, client, drafts] = await Promise.all([
    detailsForPortal(clientId),
    open ? listAiOptions(true) : [],
    open ? listGuides(true) : [],
    clientId
      ? supabase.from("clients").select("payment_url").eq("id", clientId).maybeSingle()
      : { data: null, error: null },
    open
      ? draftsForPortal(projectId, input.userId)
      : { mine: [] as StepDraft[], startedByOthers: [] as string[] },
  ]);
  const view = buildPortalView(
    project.data as ProjectRow | null,
    (requirements.data ?? []) as RequirementRow[],
    (evidence.data ?? []) as EvidenceRow[],
    (facts.data ?? []) as Array<{ fact_key: string; value: unknown }>,
    details,
  );
  if (client.error) throw client.error;
  return {
    ...view,
    options,
    guides: guides.map(({ id, step, provider, link, instructions }) => ({
      id,
      step,
      provider,
      link,
      instructions: instructions.map((s) => clientText(s)),
    })),
    paymentUrl: (client.data?.payment_url as string | null | undefined) ?? null,
    drafts: drafts.mine,
    startedByOthers: drafts.startedByOthers,
  };
}

export async function getProjectDetailFn(input: { data: string }) {
  const projectId = projectIdSchema.parse(input.data);
  const supabase = getServiceSupabase();
  const [project, requirements, gates, evidence, verifications, facts, events] = await Promise.all([
    supabase.from("projects").select("*").eq("id", projectId).maybeSingle(),
    supabase.from("requirements").select("*").eq("project_id", projectId).order("created_at"),
    supabase.from("gates").select("*").eq("project_id", projectId),
    supabase
      .from("evidence")
      .select("requirement_id, kind, payload, created_at")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false }),
    supabase
      .from("verifications")
      .select("requirement_id, check_key, result, message, verified_by, created_at")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false }),
    supabase
      .from("facts")
      .select("fact_key, value, source, source_quote, confidence")
      .eq("project_id", projectId),
    supabase
      .from("events")
      .select("actor, event_type, payload, created_at")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })
      .limit(40),
  ]);
  if (project.error) throw project.error;
  return {
    project: project.data,
    requirements: requirements.data ?? [],
    gates: gates.data ?? [],
    evidence: evidence.data ?? [],
    verifications: verifications.data ?? [],
    facts: facts.data ?? [],
    events: events.data ?? [],
  };
}

const submitSchema = z
  .object({
    requirementId: z.string().uuid(),
    projectId: z.string().uuid(),
    kind: z.enum(["file", "url", "text", "access_grant", "approval"]),
    value: z.string().max(10_000).default(""),
    fields: z.record(z.string().max(80), z.string().max(20_000)).default({}),
    /** "I can't do this yet": the client explains in value what's in the way. */
    stuck: z.boolean().default(false),
    /** When the answer on this person's page was sent; null if there was none. */
    lastAnswerAt: z.string().max(40).nullable().optional(),
  })
  .refine((d) => !d.stuck || d.value.trim().length > 0, {
    message: "Tell us what's in the way so we can help.",
  });

export type SubmitRequirementInput = z.input<typeof submitSchema>;

export async function submitRequirementFn(input: { data: SubmitRequirementInput; userId: string }) {
  const data = submitSchema.parse(input.data);
  const supabase = getServiceSupabase();

  await assertNotArchived(supabase, data.projectId, NOT_AVAILABLE_MESSAGE);

  const { data: req, error: reqErr } = await supabase
    .from("requirements")
    .select("id, project_id, template_key, owner, status, type")
    .eq("id", data.requirementId)
    .maybeSingle();
  if (reqErr) throw reqErr;
  if (!req || req.project_id !== data.projectId) throw new Error("This step was not found.");
  if (req.owner !== "client") throw new Error("This step is handled by the DABR team.");
  if (req.status === "verified" || req.status === "waived") {
    throw new Error("This step is already complete.");
  }

  // Two people on the same step: the second is told, not saved over the first.
  if (data.lastAnswerAt !== undefined) {
    const { data: last, error } = await supabase
      .from("evidence")
      .select("created_at")
      .eq("requirement_id", data.requirementId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    if (last && Date.parse(last.created_at) > Date.parse(data.lastAnswerAt ?? "1970-01-01"))
      throw new Error(
        "Someone else sent an answer for this step while you were typing. Reload the page to see it. Your text is saved.",
      );
  }

  const { error: evErr } = await supabase.from("evidence").insert({
    requirement_id: data.requirementId,
    project_id: data.projectId,
    kind: data.stuck ? "text" : data.kind,
    payload: { value: data.value, fields: data.stuck ? {} : data.fields, stuck: data.stuck },
  });
  if (evErr) throw evErr;
  await clearDraft(data.requirementId, input.userId);

  // Stuck: no checks, straight to Mahad with the client's explanation.
  if (data.stuck) {
    const { error } = await supabase
      .from("requirements")
      .update({
        status: "submitted",
        rejection_reason: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.requirementId);
    if (error) throw error;
    await recomputeProjectGates(supabase, data.projectId);
    await logEvent(supabase, data.projectId, "client", "requirement_stuck", {
      requirement_id: data.requirementId,
      note: data.value.slice(0, 500),
    });
    return { status: "submitted", checks: [] };
  }

  // Automated checks attached to the rulebook template
  let checkKeys: string[] = [];
  if (req.template_key) {
    const { data: tpl } = await supabase
      .from("requirement_templates")
      .select("checks")
      .eq("template_key", req.template_key)
      .maybeSingle();
    checkKeys = (tpl?.checks as string[] | null) ?? [];
  }
  // The client's own domains, so policy pages elsewhere (wix.com...) are caught.
  const clientDomains: string[] = [];
  if (checkKeys.includes("privacy_page_live")) {
    const { data: domainFacts } = await supabase
      .from("facts")
      .select("value")
      .eq("project_id", data.projectId)
      .in("fact_key", ["domain.url", "website.url"]);
    for (const f of domainFacts ?? []) if (typeof f.value === "string") clientDomains.push(f.value);
    const { data: a2pReq } = await supabase
      .from("requirements")
      .select("id")
      .eq("project_id", data.projectId)
      .eq("template_key", "a2p.registration_data")
      .maybeSingle();
    if (a2pReq) {
      const { data: ev } = await supabase
        .from("evidence")
        .select("payload")
        .eq("requirement_id", a2pReq.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const site = (ev?.payload as { fields?: Record<string, string> } | null)?.fields?.website;
      if (site) clientDomains.push(site);
    }
  }
  const runs = await runAutoChecks(checkKeys, data.fields, data.value, { clientDomains });
  if (runs.length > 0) {
    const { error: vErr } = await supabase.from("verifications").insert(
      runs.map((r) => ({
        requirement_id: data.requirementId,
        project_id: data.projectId,
        check_key: r.check_key,
        result: r.result,
        message: r.message,
        details: r.details,
        verified_by: "automated",
      })),
    );
    if (vErr) console.warn("[verifications] insert failed", vErr.message);
  }

  const failed = runs.filter((r) => r.result === "fail");
  // A client's own approval is the evidence; everything else needs Mahad's review.
  const nextStatus =
    failed.length > 0 ? "rejected" : data.kind === "approval" ? "verified" : "submitted";

  const { error } = await supabase
    .from("requirements")
    .update({
      status: nextStatus,
      rejection_reason: failed.length > 0 ? failed.map((f) => f.message).join(" ") : null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", data.requirementId);
  if (error) throw error;

  await recomputeProjectGates(supabase, data.projectId);
  await logEvent(supabase, data.projectId, "client", "requirement_submitted", {
    requirement_id: data.requirementId,
    status: nextStatus,
    checks: runs.map((r) => ({ key: r.check_key, result: r.result })),
  });

  return {
    status: nextStatus,
    checks: runs.map((r) => ({ check_key: r.check_key, result: r.result, message: r.message })),
  };
}

const projectIdsSchema = z.object({
  projectIds: z.array(z.string().uuid()).min(1).max(200),
});

export type ProjectIdsInput = z.input<typeof projectIdsSchema>;

function archiveError(error: unknown): Error {
  return isMissingColumnError(error)
    ? new Error(
        "Archiving isn't set up yet: run supabase/migrations/007_archive_projects.sql in the Supabase SQL editor.",
      )
    : (error as Error);
}

/**
 * Hides onboardings from the dashboard, review queue and client portal.
 * Nothing is deleted: answers, checks, facts and history stay for a restore.
 */
export async function archiveProjectsFn(input: { data: ProjectIdsInput }) {
  const data = projectIdsSchema.parse(input.data);
  const supabase = getServiceSupabase();
  const { data: rows, error } = await supabase
    .from("projects")
    .update({ archived_at: new Date().toISOString(), archived_by: "Mahad" })
    .in("id", data.projectIds)
    .is("archived_at", null)
    .select("id");
  if (error) throw archiveError(error);
  const ids = (rows ?? []).map((r) => String(r.id));
  await Promise.all(ids.map((id) => logEvent(supabase, id, "Mahad", "project_archived")));
  return { archived: ids.length };
}

export async function restoreProjectsFn(input: { data: ProjectIdsInput }) {
  const data = projectIdsSchema.parse(input.data);
  const supabase = getServiceSupabase();
  const { data: rows, error } = await supabase
    .from("projects")
    .update({ archived_at: null, archived_by: null })
    .in("id", data.projectIds)
    .not("archived_at", "is", null)
    .select("id");
  if (error) throw archiveError(error);
  const ids = (rows ?? []).map((r) => String(r.id));
  await Promise.all(ids.map((id) => logEvent(supabase, id, "Mahad", "project_restored")));
  return { restored: ids.length };
}
