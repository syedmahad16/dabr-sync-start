import { describe, expect, it } from "vitest";
import { computeProgress, isActionable, type ProgressRequirement } from "@/lib/domain";

const step = (
  id: string,
  gate: string,
  blocks: string | null,
  status = "verified",
): ProgressRequirement => ({ id, gate, blocks, status, owner: "client" });

const feature = (reqs: ProgressRequirement[], name: string) =>
  computeProgress(reqs).features.find((f) => f.feature === name);

describe("computeProgress", () => {
  it("a pending SMS step never blocks the website", () => {
    const reqs = [
      step("scope", "access_compliance", null),
      step("carrier", "testing", "sms", "requested"),
      step("launch", "go_live", "website"),
    ];
    expect(feature(reqs, "website")?.ready).toBe(true);
    expect(feature(reqs, "sms")?.ready).toBe(false);
  });

  it("a shared step holds up every feature", () => {
    const reqs = [
      step("scope", "access_compliance", null, "requested"),
      step("carrier", "testing", "sms"),
      step("launch", "go_live", "website"),
    ];
    expect(feature(reqs, "website")?.ready).toBe(false);
    expect(feature(reqs, "sms")?.ready).toBe(false);
  });

  it("sending a step back re-opens its stage and locks the later ones", () => {
    const before = [step("a", "access_compliance", null), step("b", "build", null, "requested")];
    expect(computeProgress(before).currentGate).toBe("build");
    expect(computeProgress(before).gateStatus.access_compliance).toBe("passed");

    const after = computeProgress([{ ...before[0], status: "rejected" }, before[1]]);
    expect(after.currentGate).toBe("access_compliance");
    expect(after.gateStatus.access_compliance).toBe("open");
    expect(after.gateStatus.build).toBe("locked");
  });

  it("only verified and waived count as cleared; 'submitted' does not", () => {
    const one = (status: string) => computeProgress([step("a", "kickoff", null, status)]);
    expect(one("verified").allClear).toBe(true);
    expect(one("waived").allClear).toBe(true);
    for (const s of ["not_started", "requested", "submitted", "rejected"])
      expect(one(s).allClear, s).toBe(false);
  });
});

describe("isActionable", () => {
  it("opens a step once its own feature reaches that stage", () => {
    const reqs = [
      step("sms-access", "access_compliance", "sms", "requested"),
      step("sms-test", "testing", "sms", "requested"),
      step("web-test", "testing", "website", "requested"),
    ];
    const progress = computeProgress(reqs);
    expect(isActionable(reqs[0], progress)).toBe(true);
    expect(isActionable(reqs[1], progress)).toBe(false);
    expect(isActionable(reqs[2], progress)).toBe(true);
  });
});
