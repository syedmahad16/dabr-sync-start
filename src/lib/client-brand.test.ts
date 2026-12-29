import { describe, expect, it } from "vitest";
import { clientContent, clientText } from "@/lib/client-brand";
import { REQUIREMENT_CONTENT } from "@/lib/requirement-content";
import { seed } from "@/test/seed-data";

const VENDOR = /\bghl\b|go\s*high\s*level|high\s*level/i;

describe("clients never see the vendor name", () => {
  it.each([
    "Log in to GHL",
    "your GoHighLevel sub-account",
    "Go High Level setup",
    "HighLevel's calendar",
    "a High Level account",
  ])("rewrites: %s", (text) => expect(clientText(text)).not.toMatch(VENDOR));

  it("leaves other text alone", () => {
    expect(clientText("Send us your logo")).toBe("Send us your logo");
  });

  it("covers every built-in step title", () => {
    for (const t of seed.requirementTemplates)
      expect(clientText(t.title), t.template_key).not.toMatch(VENDOR);
  });

  it("covers every built-in step's instructions and answer boxes", () => {
    for (const [key, content] of Object.entries(REQUIREMENT_CONTENT)) {
      const { why, review, steps, fields } = clientContent(content);
      // Internal keys (such as "ghl_email") aren't shown to clients.
      const shown = JSON.stringify({ why, review, steps, fields }, (k, v) =>
        k === "key" ? undefined : v,
      );
      expect(shown, key).not.toMatch(VENDOR);
    }
  });
});
