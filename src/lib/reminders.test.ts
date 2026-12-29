import { describe, expect, it } from "vitest";
import { isClientDaytime, reminderDue, reminderText } from "./reminders";

describe("reminders", () => {
  const day = 86_400_000;
  it("comes after 2, 4 and 6 quiet days", () => {
    expect([0, 1.9, 2, 3.9, 4, 6, 40].map((d) => reminderDue(0, d * day))).toEqual([
      null,
      null,
      2,
      2,
      4,
      6,
      6,
    ]);
  });
  it("uses the client's clock, on weekdays", () => {
    const t = Date.parse("2026-06-02T15:00:00Z"); // Tuesday
    expect(isClientDaytime(t, "America/New_York")).toBe(true); // 11am
    expect(isClientDaytime(t, "Pacific/Honolulu")).toBe(false); // 5am
    expect(isClientDaytime(t, "Asia/Karachi")).toBe(false); // 8pm
    expect(isClientDaytime(Date.parse("2026-06-06T15:00:00Z"), "America/New_York")).toBe(false);
  });
  it("covers every open step in one message, without leftovers", () => {
    for (const d of [2, 4, 6] as const) {
      const r = reminderText(d, "Happy Dogs", [
        "List your services",
        "Add your logo",
        "Pick a voice",
      ]);
      expect(r.text).toContain("“List your services” (and 2 more steps)");
      expect(r.text).not.toMatch(/undefined|: \.|\n$/);
      expect(r.subject).toContain("3 steps");
    }
  });
});
