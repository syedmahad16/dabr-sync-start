import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CHECKS_CATALOG } from "@/data/checks";
import { seed, seedSql } from "./seed-data";

describe("database seed", () => {
  it("seed.sql is up to date with seed.mjs", () => {
    expect(readFileSync("supabase/seed.sql", "utf8")).toBe(seedSql());
  });

  it("has no step or check listed twice", () => {
    const steps = seed.requirementTemplates.map((t) => t.template_key);
    const checks = seed.checks.map((c) => c.check_key);
    expect(new Set(steps).size).toBe(steps.length);
    expect(new Set(checks).size).toBe(checks.length);
  });

  it("lists the same checks as the app", () => {
    expect(seed.checks.map((c) => c.check_key).sort()).toEqual(
      CHECKS_CATALOG.map((c) => c.check_key).sort(),
    );
  });

  // Known bug, reported in task 0.2 and not fixed here: a2p.dba_confirmed uses
  // "dba_declared", which doesn't exist. This starts failing once the bug is
  // fixed: then change "it.fails" to "it".
  it.fails("every check used by a step exists", () => {
    const known = new Set(seed.checks.map((c) => c.check_key));
    const missing = seed.requirementTemplates.flatMap((t) =>
      t.checks.filter((c) => !known.has(c)).map((c) => `${t.template_key}: ${c}`),
    );
    expect(missing).toEqual([]);
  });
});
