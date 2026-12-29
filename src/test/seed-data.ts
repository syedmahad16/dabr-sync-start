import { execFileSync } from "node:child_process";
import type { RequirementTemplate } from "@/lib/rulebook-engine";

const run = (flag: string) =>
  execFileSync(process.execPath, ["supabase/seed.mjs", flag], { encoding: "utf8" });

/** The real built-in steps and checks. Reads the seed file only, never a database. */
export const seed = JSON.parse(run("--json")) as {
  checks: Array<{ check_key: string }>;
  requirementTemplates: RequirementTemplate[];
};

export const seedSql = () => run("--sql");
