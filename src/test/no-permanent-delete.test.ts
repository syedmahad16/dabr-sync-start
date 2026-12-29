import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

// Projects are archived, never deleted. The database would delete every answer
// and the history along with the project, and there is no undo.
it("no server code permanently deletes a project", () => {
  const files = readdirSync("src/server").filter((f) => f.endsWith(".ts") && !f.includes(".test."));
  expect(files).toContain("projects.ts");
  for (const f of files) {
    const code = readFileSync(`src/server/${f}`, "utf8");
    expect(code, f).not.toMatch(/from\(\s*["'`]projects["'`]\s*\)\s*\.delete\(/);
  }
});
