import { describe, expect, it, vi } from "vitest";
import { safeNext } from "@/lib/page-access";

vi.mock("@/functions/auth", () => ({ getMeFn: vi.fn() }));

describe("safeNext", () => {
  it("keeps pages in this app", () => {
    expect(safeNext("/portal/abc?step=2")).toBe("/portal/abc?step=2");
  });
  it.each([
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "/\t/evil.example",
    "javascript:alert(1)",
    undefined,
  ])("never leaves the app: %j", (next) =>
    expect(new URL(safeNext(next), "https://app.test").origin).toBe("https://app.test"),
  );
});
