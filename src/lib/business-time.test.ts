import { describe, expect, it } from "vitest";
import { workedMs, workingMs, workingTimeText, type WorkSettings } from "./business-time";

const S: WorkSettings = {
  timezone: "America/New_York",
  dayStart: "09:00",
  dayEnd: "17:00",
  holidays: ["12-25", "01-01", "2026-11-26"],
};
const hours = (from: string, to: string, s = S) =>
  workingMs(Date.parse(from), Date.parse(to), s) / 3_600_000;

describe("working time", () => {
  it("counts one working day as 8 hours", () => {
    expect(hours("2026-06-02T09:00:00-04:00", "2026-06-03T09:00:00-04:00")).toBe(8);
  });
  it("counts nothing from Friday evening to Monday morning", () => {
    expect(hours("2026-06-05T18:30:00-04:00", "2026-06-08T09:00:00-04:00")).toBe(0);
  });
  it("counts a late Friday request only for the time that was open", () => {
    expect(hours("2026-06-05T16:30:00-04:00", "2026-06-08T10:00:00-04:00")).toBe(1.5);
  });
  it("skips yearly and one-off holidays", () => {
    expect(hours("2026-12-24T09:00:00-05:00", "2026-12-28T17:00:00-05:00")).toBe(16);
    expect(hours("2026-12-31T09:00:00-05:00", "2027-01-04T17:00:00-05:00")).toBe(16);
    expect(hours("2026-11-25T09:00:00-05:00", "2026-11-27T17:00:00-05:00")).toBe(16);
    expect(hours("2027-11-26T09:00:00-05:00", "2027-11-26T17:00:00-05:00")).toBe(8);
  });
  it("is right across both clock changes", () => {
    // Clocks go forward on 8 March 2026 and back on 1 November 2026.
    expect(hours("2026-03-06T16:00:00-05:00", "2026-03-09T10:00:00-04:00")).toBe(2);
    expect(hours("2026-10-30T16:00:00-04:00", "2026-11-02T10:00:00-05:00")).toBe(2);
  });
  it("is right on the day of a clock change itself", () => {
    // Open round the clock in Cairo, where clocks changed on Friday 24 April 2026.
    const cairo = { ...S, timezone: "Africa/Cairo", dayStart: "00:00", dayEnd: "23:00" };
    expect(hours("2026-04-23T21:00:00Z", "2026-04-24T21:00:00Z", cairo)).toBeCloseTo(22, 0);
  });
  it("uses DABR's day, not UTC's", () => {
    // Monday 22:00 UTC is 18:00 in New York: closed.
    expect(hours("2026-06-08T22:00:00Z", "2026-06-09T13:00:00Z")).toBe(0);
  });
  it("is never negative", () => {
    expect(hours("2026-06-03T12:00:00-04:00", "2026-06-02T12:00:00-04:00")).toBe(0);
  });
});

describe("time worked on a ticket", () => {
  const at = (d: string) => `${d}:00-04:00`;
  it("pauses while waiting on the client and in the queue", () => {
    const changes = [
      { to: "submitted", at: at("2026-06-01T09:00") },
      { to: "queued", at: at("2026-06-01T10:00") },
      { to: "in_progress", at: at("2026-06-02T09:00") },
      { to: "waiting_on_client", at: at("2026-06-02T12:00") },
      { to: "queued", at: at("2026-06-04T09:00") },
      { to: "in_progress", at: at("2026-06-04T11:00") },
    ];
    const now = Date.parse(at("2026-06-04T13:00"));
    expect(workedMs(changes, now, S) / 3_600_000).toBe(5);
    expect(
      workedMs([...changes, { to: "done", at: at("2026-06-04T12:00") }], now, S) / 3_600_000,
    ).toBe(4);
  });
  it("reads naturally", () => {
    const h = 3_600_000;
    expect([0, 0.2 * h, 3 * h, 8 * h, 20 * h].map((ms) => workingTimeText(ms, S))).toEqual([
      "0h",
      "under 1h",
      "3h",
      "1 day",
      "2 days 4h",
    ]);
  });
});
