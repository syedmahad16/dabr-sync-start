import { clientField, clientText } from "@/lib/client-brand";
import { computeProgress, isActionable } from "@/lib/domain";
import type { RequirementField } from "@/lib/requirement-content";
import type { TypedDetails } from "@/lib/shared-details";
import type { EvidenceRow, ProjectRow, RequirementRow } from "@/lib/types";

/** One of the client's own steps. Internal columns are left out on purpose. */
export type PortalStep = Pick<
  RequirementRow,
  | "id"
  | "template_key"
  | "module"
  | "title"
  | "type"
  | "owner"
  | "gate"
  | "blocks"
  | "status"
  | "rejection_reason"
  | "description"
  | "fields"
  | "source"
  | "created_at"
>;

/**
 * Everything the client's browser is given, and nothing else. Internal tasks,
 * waiver reasons and staff names must never be added here. Clients never see
 * "GHL" either: it's the Dabr Platform to them.
 */
export function buildPortalView(
  project: ProjectRow | null,
  reqs: RequirementRow[],
  evidence: EvidenceRow[],
  facts: Array<{ fact_key: string; value: unknown }>,
  /** The client's own live business details, to pre-fill steps. */
  details: TypedDetails = { locations: [], services: [] },
) {
  if (!project || project.archived_at) {
    return {
      project: null,
      archived: Boolean(project),
      requirements: [] as PortalStep[],
      features: [] as Array<{ feature: string; ready: boolean }>,
      waiting: [] as Array<{ id: string; title: string }>,
      evidence: [] as EvidenceRow[],
      facts: [] as Array<{ fact_key: string; value: string }>,
      details: { locations: [], services: [] } as TypedDetails,
    };
  }
  const progress = computeProgress(reqs);
  const own = reqs.filter((r) => r.owner === "client");
  const ownIds = new Set(own.map((r) => r.id));
  return {
    project: { id: project.id, name: project.name },
    archived: false,
    requirements: own.map((r): PortalStep => ({
      id: r.id,
      template_key: r.template_key,
      module: r.module,
      title: clientText(r.title),
      type: r.type,
      owner: r.owner,
      gate: r.gate,
      blocks: r.blocks,
      status: r.status,
      rejection_reason: r.status === "rejected" ? clientText(r.rejection_reason) : null,
      description: clientText(r.description),
      fields: Array.isArray(r.fields) ? (r.fields as RequirementField[]).map(clientField) : null,
      source: r.source,
      created_at: r.created_at,
    })),
    features: progress.features.map((f) => ({ feature: f.feature, ready: f.ready })),
    // Third-party waits (such as the carrier review) are the one thing on our
    // side that clients are told about, by title only.
    waiting: reqs
      .filter(
        (r) =>
          r.owner === "internal" &&
          r.type === "external_wait" &&
          ["requested", "not_started", "rejected"].includes(r.status) &&
          isActionable(r, progress),
      )
      .map((r) => ({ id: r.id, title: clientText(r.title) })),
    details,
    evidence: evidence.filter((e) => ownIds.has(e.requirement_id)),
    facts: facts.map((f) => ({
      fact_key: String(f.fact_key),
      value: typeof f.value === "string" ? f.value : JSON.stringify(f.value ?? ""),
    })),
  };
}
