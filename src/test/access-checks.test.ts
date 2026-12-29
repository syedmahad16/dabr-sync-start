import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Open to signed-out people. Adding a name here needs a very good reason. */
const PUBLIC = [
  "getMeFn", // answers null when signed out
  "signInFn",
  "signOutFn",
  "getInviteFn", // needs a one-time link
  "acceptInviteFn", // needs a one-time link
  "acceptInviteSignedInFn", // checks the session and the link itself
  "requestPasswordResetFn", // always gives the same answer
  "resetPasswordFn", // needs a one-time link
];

const functions = readdirSync("src/functions").flatMap((file) =>
  readFileSync(`src/functions/${file}`, "utf8")
    .split(/^(?=export const )/m)
    .filter((block) => block.includes("createServerFn("))
    .map((block) => ({ name: /^export const (\w+)/.exec(block)?.[1] ?? file, block })),
);

describe("every server function checks who is asking", () => {
  it("finds the functions, and the public list has no leftovers", () => {
    expect(functions.length).toBeGreaterThan(20);
    const names = functions.map((f) => f.name);
    for (const p of PUBLIC) expect(names).toContain(p);
  });

  it.each(functions.map((f) => [f.name, f.block]))("%s", (name, block) => {
    if (PUBLIC.includes(name)) return;
    const staff = block.includes(".middleware([staffOnly])");
    const check =
      /await (requireProjectAccess\((data|data\.projectId)\)|requireClientMember\(data\.clientId\)|requireTicketMember\(data\.ticketId\));/.exec(
        block,
      );
    expect(staff || check !== null, `${name} has no access check`).toBe(true);
    // The check must come before the real work is loaded.
    if (check) expect(check.index).toBeLessThan(block.indexOf(": run }"));
  });

  it("server functions are only defined in src/functions", () => {
    const outside = (readdirSync("src", { recursive: true }) as string[])
      .filter((f) => /\.tsx?$/.test(f) && !f.startsWith("functions") && !f.includes(".test."))
      .filter((f) => readFileSync(`src/${f}`, "utf8").includes("createServerFn("));
    expect(outside).toEqual([]);
  });
});
