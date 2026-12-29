import type { TierSnapshot } from "@/lib/tiers";
import type { RequirementField } from "@/lib/requirement-content";

export interface ProjectRow {
  id: string;
  name: string;
  client_business_name?: string;
  status: string;
  current_gate: string;
  created_at: string;
  updated_at?: string;
  archived_at?: string | null;
  archived_by?: string | null;
  tier_snapshot?: TierSnapshot | null;
}

export interface RequirementRow {
  id: string;
  project_id: string;
  template_key: string | null;
  module: string;
  title: string;
  type: string;
  owner: "client" | "internal";
  gate: string;
  blocks: string | null;
  status: string;
  rejection_reason: string | null;
  waiver_reason?: string | null;
  waived_by?: string | null;
  due_at?: string | null;
  description?: string | null;
  fields?: RequirementField[] | null;
  source?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface EvidenceRow {
  requirement_id: string;
  kind: string;
  payload: { value?: string; fields?: Record<string, string>; stuck?: boolean } | null;
  created_at: string;
}

export interface VerificationRow {
  requirement_id: string;
  check_key: string;
  result: "pass" | "warn" | "fail";
  message: string | null;
  verified_by: string;
  created_at: string;
}

/** An answer still being typed. Only ever shown to the person typing it. */
export interface StepDraft {
  requirement_id: string;
  fields: Record<string, string>;
  value: string;
  stuck: boolean;
  version: number;
}

/** The client's latest message on this step was "I can't do this yet". */
export const isStuck = (evidence: Pick<EvidenceRow, "payload"> | null | undefined): boolean =>
  Boolean(evidence?.payload?.stuck);

/** Latest row per requirement (rows must be sorted newest first). */
export function latestBy<T extends { requirement_id: string }>(rows: T[]): Map<string, T> {
  const m = new Map<string, T>();
  for (const r of rows) if (!m.has(r.requirement_id)) m.set(r.requirement_id, r);
  return m;
}

export function groupBy<T>(rows: T[], key: (r: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    const list = m.get(k) ?? [];
    list.push(r);
    m.set(k, list);
  }
  return m;
}
