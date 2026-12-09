export type ModuleKey =
  "core" | "a2p" | "voice_ai" | "booking" | "website" | "domain" | "ghl_buildout";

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

  if (condition === "booking_platform exists") {
    const val = factsMap.get("booking.platform")?.toLowerCase();
    return Boolean(val && val !== "none" && val !== "null");
  }

  if (condition === "has_current=yes") {
    const val = factsMap.get("website.has_current")?.toLowerCase();
    return val === "yes" || val === "true";
  }

  if (condition === "review_funnel=yes") {
    const val = factsMap.get("ghl.review_funnel")?.toLowerCase();
    return val === "yes" || val === "true";
  }

  if (condition === "meta_ads=yes") {
    const val = factsMap.get("ghl.meta_ads")?.toLowerCase();
    return val === "yes" || val === "true";
  }

  if (condition === "integration_source exists") {
    const val = factsMap.get("ghl.integration_source")?.toLowerCase();
    return Boolean(val && val !== "none" && val !== "null");
  }

  if (condition === "import_source exists") {
    const val = factsMap.get("ghl.import_source")?.toLowerCase();
    return Boolean(val && val !== "none" && val !== "null");
  }

  return false;
}

/**
 * Computes which modules are active based on detected modules + rulebook triggers.
 * Rule: if voice_ai is sold -> a2p is required, full stop.
 */
export function resolveActiveModules(detected: string[]): Set<string> {
  const active = new Set<string>(["core", ...detected]);
  if (active.has("voice_ai") || active.has("ghl_buildout")) {
    active.add("a2p");
  }
  if (active.has("website")) {
    active.add("domain");
  }
  return active;
}

export function generateRequirementsFromTemplates(
  templates: RequirementTemplate[],
  detectedModules: string[],
  confirmedFacts: ConfirmedFact[],
) {
  const enabledModules = resolveActiveModules(detectedModules);
  const factsMap = new Map(confirmedFacts.map((f) => [f.fact_key, f.value]));

  return templates
    .filter((tpl) => evaluateCondition(tpl.condition, enabledModules, factsMap))
    .map((tpl) => ({
      template_key: tpl.template_key,
      module: tpl.module,
      title: tpl.title,
      type: tpl.type,
      owner: tpl.owner === "Mahad" ? ("internal" as const) : ("client" as const),
      gate: tpl.gate,
      blocks: tpl.blocks,
      status: "requested" as const,
    }));
}
