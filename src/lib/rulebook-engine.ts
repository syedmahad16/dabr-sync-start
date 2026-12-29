import { DECISION_FACTS, isNo, isPresent, isYes } from "@/lib/fact-catalog";

export type ModuleKey =
  "core" | "a2p" | "voice_ai" | "ai_chat" | "booking" | "website" | "domain" | "ghl_buildout";

export type GateKey = "access_compliance" | "kickoff" | "build" | "testing" | "go_live";

export interface RequirementTemplate {
  template_key: string;
  module: string;
  title: string;
  type: "info" | "file" | "access" | "decision" | "verification" | "approval" | "external_wait";
  owner: "client" | "Mahad";
  condition: string;
  checks: string[];
  gate: GateKey;
  blocks: string | null;
  due_days: number;
  /** "retired": kept for projects that already have it, never added to new ones. */
  status?: string;
}

export interface ConfirmedFact {
  fact_key: string;
  value: string;
}

/**
 * Evaluates whether a requirement template's condition matches the enabled
 * modules and confirmed facts.
 */
export function evaluateCondition(
  condition: string,
  enabledModules: Set<string>,
  factsMap: Map<string, string>,
): boolean {
  if (condition === "always") return true;

  if (condition.startsWith("module=")) {
    const mod = condition.slice("module=".length).trim();
    return enabledModules.has(mod);
  }

  if (condition.startsWith("module in ")) {
    const mods = condition
      .slice("module in ".length)
      .split("|")
      .map((m) => m.trim());
    return mods.some((m) => enabledModules.has(m));
  }

  if (condition === "has_current=yes") {
    // A URL for the current site counts as "yes" too.
    const v = factsMap.get("website.has_current") ?? "";
    return isYes(v) || /^(https?:\/\/|www\.)/i.test(v.trim());
  }

  const yesNo: Record<string, string> = {
    "review_funnel=yes": "ghl.review_funnel",
    "meta_ads=yes": "ghl.meta_ads",
    "subaccount_transfer=yes": "ghl.subaccount_transfer",
  };
  if (yesNo[condition]) return isYes(factsMap.get(yesNo[condition]));

  // "Not explicitly no": unknown counts as yes, so nothing is skipped silently.
  const notNo: Record<string, string> = {
    "existing_subaccount!=no": "ghl.existing_subaccount",
  };
  if (notNo[condition]) return !isNo(factsMap.get(notNo[condition]));

  const exists: Record<string, string> = {
    "booking_platform exists": "booking.platform",
    "integration_source exists": "ghl.integration_source",
    "import_source exists": "ghl.import_source",
    "payments_provider exists": "payments.provider",
  };
  if (exists[condition]) return isPresent(factsMap.get(exists[condition]));

  // Unknown condition: include the requirement rather than silently dropping it.
  console.warn(`[rulebook] Unknown condition "${condition}", including requirement`);
  return true;
}

/**
 * Computes which modules are active based on detected modules + rulebook triggers.
 * Rule: if voice_ai, the AI text assistant or a GHL build-out is sold -> a2p is required.
 */
export function resolveActiveModules(detected: string[]): Set<string> {
  const active = new Set<string>(["core", ...detected]);
  if (active.has("voice_ai") || active.has("ai_chat") || active.has("ghl_buildout")) {
    active.add("a2p");
  }
  if (active.has("website")) {
    active.add("domain");
  }
  return active;
}

/** Why a template was left out, for the admin preview. */
export interface SkippedTemplate {
  template_key: string;
  title: string;
  reason: string;
}

/**
 * Rules that sit on top of the template conditions. They live in code so a fix
 * applies even before the database templates are updated.
 */
function skipReason(
  tpl: RequirementTemplate,
  enabledModules: Set<string>,
  factsMap: Map<string, string>,
  includedKeys: Set<string>,
): string | null {
  // A decision the admin already confirmed from the scope is not asked again
  // (asking invites the client to add things that were never sold).
  const decisionFact = DECISION_FACTS[tpl.template_key];
  if (decisionFact) {
    const v = factsMap.get(decisionFact);
    if (isYes(v) || isNo(v)) return `Already decided in the scope (${decisionFact} = ${v})`;
  }
  // Calendar setup only asked if calendars are in scope.
  if (tpl.template_key === "ghl.calendars_needed" && isNo(factsMap.get("ghl.calendars_in_scope")))
    return "Not setting up calendars for this client";
  // Booking platform already settled in scope (e.g. "none", "GHL", or a named tool).
  if (tpl.template_key === "booking.platform_identified") {
    const bp = (factsMap.get("booking.platform") ?? "").trim();
    if (bp && !/^(unknown|not sure|tbc|tbd)\b/i.test(bp)) {
      return `Already settled in scope (booking.platform = ${bp})`;
    }
  }
  // If booking is handled inside GHL/DABR (or none), don't ask for external booking access/IDs.
  if (tpl.template_key === "booking.access" || tpl.template_key === "booking.ids") {
    const bp = (factsMap.get("booking.platform") ?? "").trim();
    if (/^(ghl|gohighlevel|dabr|none|no)\b/i.test(bp)) {
      return `Booking is handled in ${/^(none|no)\b/i.test(bp) ? "none" : "Dabr / GHL"}`;
    }
  }
  // DABR builds in its agency GHL sub-account unless the client explicitly has an existing one.
  if (
    tpl.template_key === "ghl.subaccount_access" &&
    !isYes(factsMap.get("ghl.existing_subaccount"))
  )
    return "DABR builds in agency GHL sub-account";
  // Same system asked twice: booking access already covers the integration's access.
  if (tpl.template_key === "ghl.booking_access" && includedKeys.has("booking.access"))
    return 'Covered by "Delegated access to booking platform"';
  // The A2P business-details step already asks for the brand and legal names.
  if (tpl.template_key === "a2p.dba_confirmed" && includedKeys.has("a2p.registration_data"))
    return "Covered by the A2P business details step (it asks both names)";
  // Booking work only applies when booking or an AI that books was sold.
  if (
    tpl.module === "booking" &&
    !enabledModules.has("booking") &&
    !enabledModules.has("voice_ai") &&
    !enabledModules.has("ai_chat")
  )
    return "Booking and the AI assistants not sold";
  return null;
}

/**
 * Project-specific adjustments to a generated requirement.
 * When DABR builds the website, DABR also publishes the Privacy/Terms pages,
 * so asking the client for live links would be a dead end.
 */
function adjust(
  r: GeneratedRequirement,
  enabledModules: Set<string>,
  facts: Map<string, string>,
): GeneratedRequirement {
  // "ghl.booking_access" is access to whatever system GHL syncs with (Housecall
  // Pro, a CRM...), not necessarily a booking tool: name the actual system.
  if (r.template_key === "ghl.booking_access") {
    const name = (facts.get("ghl.integration_source") ?? "")
      .replace(/\([^)]*\)/g, "")
      .split(/[,;]| and /)[0]
      .trim();
    if (name && !/^(unknown|not sure|tbc|tbd)\b/i.test(name))
      return { ...r, title: `Delegated access to ${name} (for the GHL sync)` };
    return { ...r, title: "Delegated access to the system GHL will sync with" };
  }
  // Shared by every AI that was sold: it holds up the first one to be built.
  if (r.blocks === "ai") return { ...r, blocks: enabledModules.has("voice_ai") ? "voice" : "chat" };
  // The client gives business details only; DABR writes the messaging part.
  if (r.template_key === "a2p.registration_data")
    return { ...r, title: "Business details for text-message (A2P) registration" };
  if (r.template_key === "a2p.policy_pages_live" && enabledModules.has("website")) {
    return {
      ...r,
      title: "Publish Privacy and Terms pages on the new website (for A2P)",
      owner: "internal",
      gate: "build",
    };
  }
  return r;
}

export interface GeneratedRequirement {
  template_key: string;
  module: string;
  title: string;
  type: RequirementTemplate["type"];
  owner: "client" | "internal";
  gate: GateKey;
  blocks: string | null;
  status: "requested";
  due_at: string;
}

export function planRequirements(
  templates: RequirementTemplate[],
  detectedModules: string[],
  confirmedFacts: ConfirmedFact[],
): { included: GeneratedRequirement[]; skipped: SkippedTemplate[] } {
  const enabledModules = resolveActiveModules(detectedModules);
  const factsMap = new Map(confirmedFacts.map((f) => [f.fact_key, f.value]));
  const skipped: SkippedTemplate[] = [];

  const matching = templates
    .filter((tpl) => tpl.status !== "retired")
    .filter((tpl) => evaluateCondition(tpl.condition, enabledModules, factsMap))
    // Fact-based conditions only apply when the template's module was sold.
    // (Booking is exempt: voice AI can book without a separate booking module.)
    .filter(
      (tpl) =>
        tpl.condition.startsWith("module") ||
        tpl.module === "core" ||
        tpl.module === "booking" ||
        enabledModules.has(tpl.module),
    );
  // Two passes so rules that depend on another template ("covered by X") see
  // the final list whatever order the templates come in.
  const noDeps = new Set<string>();
  const firstPass = new Map<string, string | null>();
  for (const tpl of matching) {
    const reason = skipReason(tpl, enabledModules, factsMap, noDeps);
    firstPass.set(tpl.template_key, reason);
  }
  const includedKeys = new Set(
    matching.filter((t) => !firstPass.get(t.template_key)).map((t) => t.template_key),
  );

  const included: GeneratedRequirement[] = [];
  for (const tpl of matching) {
    const reason =
      firstPass.get(tpl.template_key) ?? skipReason(tpl, enabledModules, factsMap, includedKeys);
    if (reason) {
      skipped.push({ template_key: tpl.template_key, title: tpl.title, reason });
      continue;
    }
    included.push(
      adjust(
        {
          template_key: tpl.template_key,
          module: tpl.module,
          title: tpl.title,
          type: tpl.type,
          owner: tpl.owner === "Mahad" ? "internal" : "client",
          gate: tpl.gate,
          blocks: tpl.blocks,
          status: "requested",
          due_at: new Date(Date.now() + (tpl.due_days ?? 0) * 86_400_000).toISOString(),
        },
        enabledModules,
        factsMap,
      ),
    );
  }
  return { included, skipped };
}

export function generateRequirementsFromTemplates(
  templates: RequirementTemplate[],
  detectedModules: string[],
  confirmedFacts: ConfirmedFact[],
): GeneratedRequirement[] {
  return planRequirements(templates, detectedModules, confirmedFacts).included;
}
