import { describe, expect, it } from "vitest";
import {
  addDays,
  changeText,
  dayIn,
  dayStart,
  daysBetween,
  summarize,
  type DayValue,
} from "./metrics";

const fill = (connectionId: string, from: string, to: string, value: number): DayValue[] =>
  daysBetween(from, to).map((day) => ({ connectionId, day, metric: "calls", value }));
const calls = (rows: DayValue[], ids = ["a"]) => summarize(rows, ids, "2026-06-14", 7)[0];

describe("performance totals", () => {
  it("adds up exactly what is stored, and compares with the period before", () => {
    const s = calls([
      ...fill("a", "2026-06-08", "2026-06-14", 3),
      ...fill("a", "2026-06-01", "2026-06-07", 2),
    ]);
    expect([s.total, s.previous]).toEqual([21, 14]);
    expect(changeText(s, 7)).toBe("7 more than the 7 days before");
  });
  it("tells zero apart from not known", () => {
    expect(calls(fill("a", "2026-06-08", "2026-06-14", 0)).total).toBe(0);
    expect(calls([]).total).toBeNull();
    expect(calls(fill("a", "2026-06-14", "2026-06-14", 5)).days[0].value).toBeNull();
  });
  it("doesn't compare with an incomplete period", () => {
    const rows = [
      ...fill("a", "2026-06-08", "2026-06-14", 3),
      ...fill("a", "2026-06-02", "2026-06-07", 2),
    ];
    expect(calls(rows).previous).toBeNull();
    const two = [
      ...fill("a", "2026-06-01", "2026-06-14", 1),
      ...fill("b", "2026-06-08", "2026-06-14", 1),
    ];
    expect(calls(two, ["a", "b"])).toMatchObject({ total: 14, previous: null });
  });
  it("leaves out connections that weren't asked for", () => {
    const rows = [
      ...fill("a", "2026-06-08", "2026-06-14", 1),
      ...fill("b", "2026-06-08", "2026-06-14", 9),
    ];
    expect(calls(rows).total).toBe(7);
  });
  it("puts a moment on the right day, also when clocks change", () => {
    const ny = "America/New_York";
    expect(dayIn(Date.parse("2026-06-02T03:30:00Z"), ny)).toBe("2026-06-01");
    expect(dayStart("2026-03-09", ny) - dayStart("2026-03-08", ny)).toBe(23 * 3_600_000);
    expect(dayStart("2026-11-02", ny) - dayStart("2026-11-01", ny)).toBe(25 * 3_600_000);
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
  });
});
