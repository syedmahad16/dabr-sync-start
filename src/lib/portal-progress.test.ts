import { describe, expect, it } from "vitest";
import { portalProgress, stepsToDo } from "@/lib/portal-progress";
import type { PortalStep } from "@/lib/portal-view";

const step = (over: Partial<PortalStep>): PortalStep => ({
  id: "x",
  template_key: null,
  module: "core",
  title: "Step",
  type: "info",
  owner: "client",
  gate: "access_compliance",
  blocks: null,
  status: "requested",
  rejection_reason: null,
  description: null,
  fields: null,
  source: "rulebook",
  created_at: "2026-12-01T10:00:00Z",
  ...over,
});

describe("completion bar", () => {
  it("keeps sent and confirmed apart", () => {
    const p = portalProgress([
      step({ status: "submitted" }),
      step({ status: "verified" }),
      step({ status: "waived" }),
      step({}),
    ]);
    expect(p).toMatchObject({ sent: 1, confirmed: 2, sentPct: 75, confirmedPct: 50, notes: [] });
  });

  it("says why it went back", () => {
    expect(portalProgress([step({ status: "rejected" })]).notes[0]).toMatch(/came back to you/);
    expect(
      portalProgress([step({}), step({ created_at: "2026-12-03T10:00:00Z" })]).notes[0],
    ).toMatch(/1 step was added/);
  });

  it("copes with no steps at all", () => {
    expect(portalProgress([])).toMatchObject({ total: 0, sentPct: 0, notes: [] });
  });
});

describe("what's next", () => {
  it("puts returned steps first, then services before locations", () => {
    const order = stepsToDo([
      step({ id: "contact", template_key: "core.contact_confirmed" }),
      step({ id: "locations", template_key: "biz.locations" }),
      step({ id: "services", template_key: "biz.services" }),
      step({ id: "back", gate: "testing", status: "rejected" }),
      step({ id: "sent", status: "submitted" }),
      step({ id: "later", type: "approval", template_key: "voice.script_approval" }),
    ]).map((r) => r.id);
    expect(order).toEqual(["back", "services", "locations", "contact"]);
  });
});
