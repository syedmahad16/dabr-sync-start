import { describe, expect, it } from "vitest";
import { firstUnfinished, splitIntoPages } from "@/lib/form-pages";
import { REQUIREMENT_CONTENT } from "@/lib/requirement-content";

const pages = (key: string) => splitIntoPages(REQUIREMENT_CONTENT[key].fields ?? []);

describe("splitting steps into pages", () => {
  it("shows the A2P step one topic at a time", () => {
    expect(pages("a2p.registration_data").map((p) => p.title)).toEqual([
      "Business basics",
      "Business address",
      "Authorized representative",
      "Business information (from your CP575 form)",
    ]);
  });

  it("gives each list its own page and leaves short steps alone", () => {
    expect(pages("voice.knowledge_base")).toHaveLength(2);
    expect(pages("core.contact_confirmed")).toHaveLength(1);
  });

  it("never drops or reorders a question, in any step", () => {
    for (const [key, content] of Object.entries(REQUIREMENT_CONTENT))
      expect(
        splitIntoPages(content.fields ?? []).flatMap((p) => p.fields),
        key,
      ).toEqual(content.fields ?? []);
  });

  it("finds the first page that needs something", () => {
    const p = pages("core.contact_confirmed");
    expect(firstUnfinished(p, {})).toBe(0);
    expect(
      firstUnfinished(p, {
        contact_first_name: "Pat",
        contact_last_name: "Lee",
        contact_email: "pat@example.com",
        contact_phone: "555-010-1234",
      }),
    ).toBe(-1);
  });
});
