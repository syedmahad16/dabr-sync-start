import { describe, expect, it } from "vitest";
import { buildPortalView } from "@/lib/portal-view";
import type { ProjectRow, RequirementRow } from "@/lib/types";

const project = {
  id: "p1",
  name: "Acme",
  status: "onboarding",
  current_gate: "kickoff",
  created_at: "2026-12-01",
  client_id: "c1",
} as ProjectRow;

const row = (over: Partial<RequirementRow>): RequirementRow => ({
  id: "r1",
  project_id: "p1",
  template_key: null,
  module: "core",
  title: "Step",
  type: "info",
  owner: "client",
  gate: "access_compliance",
  blocks: null,
  status: "requested",
  rejection_reason: null,
  created_at: "2026-12-01",
  ...over,
});

describe("what a client's browser is given", () => {
  const view = buildPortalView(
    project,
    [
      row({
        id: "mine",
        status: "waived",
        waiver_reason: "SECRET waiver",
        waived_by: "SECRET name",
      }),
      row({ id: "task", owner: "internal", title: "SECRET internal task", type: "verification" }),
      row({ id: "wait", owner: "internal", title: "Carrier review", type: "external_wait" }),
      row({ id: "old", status: "submitted", rejection_reason: "SECRET old reason" }),
    ],
    [
      { requirement_id: "mine", kind: "text", payload: { value: "hi" }, created_at: "" },
      { requirement_id: "task", kind: "text", payload: { value: "SECRET note" }, created_at: "" },
    ],
    [],
  );

  it("has no internal task, note, waiver reason or old message", () => {
    expect(JSON.stringify(view)).not.toContain("SECRET");
    expect(view.requirements.map((r) => r.id)).toEqual(["mine", "old"]);
  });

  it("names third-party waits by title only", () => {
    expect(view.waiting).toEqual([{ id: "wait", title: "Carrier review" }]);
  });

  it("gives away nothing about an archived project", () => {
    const archived = buildPortalView({ ...project, archived_at: "2026-12-02" }, [row({})], [], []);
    expect(archived.archived).toBe(true);
    expect(JSON.stringify(archived)).not.toContain("Acme");
    expect(archived.requirements).toEqual([]);
  });
});
