/**
 * Shared domain vocabulary + pure progress logic.
 * Used by both server functions and UI so the two never disagree about
 * what "passed", "blocked" or "next" means.
 */

export const GATE_ORDER = ["access_compliance", "kickoff", "build", "testing", "go_live"] as const;
export type GateKey = (typeof GATE_ORDER)[number];

export const GATE_LABELS: Record<GateKey, string> = {
  access_compliance: "Access & compliance",
  kickoff: "Kickoff",
  build: "Build",
  testing: "Testing",
  go_live: "Go-live",
};

export const GATE_SHORT: Record<GateKey, string> = {
  access_compliance: "Access",
  kickoff: "Kickoff",
  build: "Build",
  testing: "Testing",
  go_live: "Go-live",
};

/** Values used in requirements.blocks: the client-facing feature a requirement holds up. */
export const FEATURES = ["voice", "chat", "sms", "website", "booking", "ghl"] as const;
export type FeatureKey = (typeof FEATURES)[number];

export const FEATURE_LABELS: Record<string, string> = {
  voice: "Voice AI",
  chat: "AI text assistant",
  sms: "SMS / A2P",
  website: "Website",
  booking: "Booking",
  ghl: "GHL build-out",
  payments: "Payments",
};

export const MODULES = [
  "core",
  "voice_ai",
  "ai_chat",
  "a2p",
  "booking",
  "website",
  "domain",
  "ghl_buildout",
] as const;
export type ModuleKey = (typeof MODULES)[number];

export const MODULE_LABELS: Record<string, string> = {
  core: "Core",
  voice_ai: "Voice AI",
  ai_chat: "AI text assistant",
  a2p: "A2P / SMS",
  booking: "Booking",
  website: "Website",
  domain: "Domain",
  ghl_buildout: "GHL build-out",
  // fact-key prefixes
  voice: "Voice AI",
  chat: "AI text assistant",
  ghl: "GHL build-out",
};

/** Modules Mahad can toggle on the admin page (core + implied modules are automatic). */
export const SELLABLE_MODULES: ModuleKey[] = [
  "voice_ai",
  "ai_chat",
  "ghl_buildout",
  "website",
  "booking",
];

export type RequirementStatus =
  "not_started" | "requested" | "submitted" | "verified" | "rejected" | "waived";

export const STATUS_LABELS: Record<RequirementStatus, string> = {
  not_started: "Not started",
  requested: "Waiting on client",
  submitted: "Needs review",
  verified: "Verified",
  rejected: "Sent back",
  waived: "Waived",
};

export type RequirementType =
  "info" | "file" | "access" | "decision" | "verification" | "approval" | "external_wait";

export const TYPE_LABELS: Record<RequirementType, string> = {
  info: "Information",
  file: "Files",
  access: "Access",
  decision: "Decision",
  verification: "Verification",
  approval: "Approval",
  external_wait: "Third-party wait",
};

export interface ProgressRequirement {
  id: string;
  gate: string;
  blocks: string | null;
  status: string;
  owner: string;
}

export const isCleared = (status: string) => status === "verified" || status === "waived";

export function gateIndex(gate: string): number {
  const i = GATE_ORDER.indexOf(gate as GateKey);
  return i === -1 ? 0 : i;
}

export interface FeatureProgress {
  feature: string;
  /** Index into GATE_ORDER of the first gate with open work, or GATE_ORDER.length when ready. */
  gateIndex: number;
  ready: boolean;
  total: number;
  cleared: number;
}

export interface ProjectProgress {
  /** Earliest gate that still has open work (project-wide). */
  currentGate: GateKey;
  allClear: boolean;
  gateStatus: Record<GateKey, "passed" | "open" | "locked">;
  features: FeatureProgress[];
  total: number;
  cleared: number;
}

function firstOpenGate(reqs: ProgressRequirement[]): number {
  for (let i = 0; i < GATE_ORDER.length; i++) {
    if (reqs.some((r) => gateIndex(r.gate) === i && !isCleared(r.status))) return i;
  }
  return GATE_ORDER.length;
}

/**
 * Feature-scoped gating.
 * A feature (voice, sms, website...) only waits on requirements that block it
 * or block everything (blocks = null). So a pending A2P carrier review holds
 * up SMS go-live but never the website launch.
 * Everything is recomputed from requirement status, so a rejection after a
 * gate passed re-opens that gate automatically.
 */
export function computeProgress(reqs: ProgressRequirement[]): ProjectProgress {
  const overall = firstOpenGate(reqs);
  const featureKeys = Array.from(
    new Set(reqs.map((r) => r.blocks).filter((b): b is string => Boolean(b))),
  );

  const features: FeatureProgress[] = featureKeys.map((feature) => {
    const relevant = reqs.filter((r) => r.blocks === feature || !r.blocks);
    const idx = firstOpenGate(relevant);
    return {
      feature,
      gateIndex: idx,
      ready: idx === GATE_ORDER.length,
      total: relevant.length,
      cleared: relevant.filter((r) => isCleared(r.status)).length,
    };
  });

  const gateStatus = Object.fromEntries(
    GATE_ORDER.map((g, i) => [g, i < overall ? "passed" : i === overall ? "open" : "locked"]),
  ) as ProjectProgress["gateStatus"];

  return {
    currentGate: GATE_ORDER[Math.min(overall, GATE_ORDER.length - 1)],
    allClear: overall === GATE_ORDER.length,
    gateStatus,
    features,
    total: reqs.length,
    cleared: reqs.filter((r) => isCleared(r.status)).length,
  };
}

/**
 * Whether a requirement can be worked on now, given feature-scoped progress.
 * A requirement is actionable once the feature it blocks has reached its gate.
 * Requirements that block nothing in particular follow the most advanced feature.
 */
export function isActionable(req: ProgressRequirement, progress: ProjectProgress): boolean {
  const idx = gateIndex(req.gate);
  if (req.blocks) {
    const f = progress.features.find((x) => x.feature === req.blocks);
    return f ? idx <= f.gateIndex : true;
  }
  if (progress.features.length === 0) {
    return idx <= gateIndex(progress.currentGate);
  }
  const furthest = Math.max(...progress.features.map((f) => f.gateIndex));
  return idx <= furthest;
}

export function humanize(key: string): string {
  return key.replace(/[_.]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
