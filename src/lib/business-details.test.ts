import { describe, expect, it } from "vitest";
import {
  describeWeek,
  hoursSchema,
  locationSchema,
  settingsSchema,
  WEEKDAYS,
  type Period,
  type Weekday,
} from "@/lib/business-details";

const week = (over: Partial<Record<Weekday, Period[]>> = {}) =>
  ({ ...Object.fromEntries(WEEKDAYS.map((d) => [d, []])), ...over }) as Record<Weekday, Period[]>;
const parse = (over: Partial<Record<Weekday, Period[]>>) =>
  hoursSchema.safeParse({ weekly: week(over), closures: [] });

describe("opening hours", () => {
  it("accepts split hours in any order, and closed days", () => {
    const r = parse({
      mon: [
        { open: "14:00", close: "18:00" },
        { open: "09:00", close: "12:00" },
      ],
    });
    expect(r.data?.weekly.mon.map((p) => p.open)).toEqual(["09:00", "14:00"]);
    expect(r.data?.weekly.sun).toEqual([]);
  });

  it("accepts closing after midnight", () => {
    expect(parse({ fri: [{ open: "18:00", close: "02:00" }] }).success).toBe(true);
    expect(parse({ sun: [{ open: "18:00", close: "02:00" }] }).success).toBe(true);
  });

  it("refuses overlaps, including a late night running into the next morning", () => {
    const late = { open: "18:00", close: "02:00" };
    const early = { open: "01:00", close: "05:00" };
    expect(parse({ fri: [late], sat: [early] }).success).toBe(false);
    expect(parse({ sun: [late], mon: [early] }).success).toBe(false); // across the week's end
    expect(
      parse({
        tue: [
          { open: "09:00", close: "13:00" },
          { open: "12:00", close: "17:00" },
        ],
      }).success,
    ).toBe(false);
  });

  it("accepts open all day, every day", () => {
    const all = [{ open: "00:00", close: "24:00" }];
    const r = parse(Object.fromEntries(WEEKDAYS.map((d) => [d, all])));
    expect(r.success).toBe(true);
    expect(describeWeek(r.data!.weekly)).toEqual(["Mon to Sun: Open 24 hours"]);
  });

  it("refuses dates that don't exist or repeat", () => {
    const closures = (...dates: string[]) =>
      hoursSchema.safeParse({ weekly: week(), closures: dates.map((date) => ({ date })) }).success;
    expect(closures("2026-12-25", "2027-01-01")).toBe(true);
    expect(closures("2027-02-30")).toBe(false);
    expect(closures("2026-12-25", "2026-12-25")).toBe(false);
  });

  it("reads well", () => {
    const day = [{ open: "09:00", close: "17:30" }];
    const w = week({ mon: day, tue: day, wed: day, fri: [{ open: "12:00", close: "01:00" }] });
    expect(describeWeek(w)).toEqual([
      "Mon to Wed: 9am to 5:30pm",
      "Thu: Closed",
      "Fri: noon to 1am (next day)",
      "Sat to Sun: Closed",
    ]);
  });
});

describe("other details", () => {
  it("needs a real time zone", () => {
    const tz = (timezone: string) =>
      locationSchema.safeParse({ name: "Main St", timezone }).success;
    expect(tz("America/New_York")).toBe(true);
    expect(tz("EST")).toBe(false);
    expect(tz("Eastern")).toBe(false);
  });

  it("only takes secure logo links", () => {
    const logo = (logo_url: string) => settingsSchema.safeParse({ logo_url }).success;
    expect(logo("https://example.com/logo.png")).toBe(true);
    expect(logo("javascript:alert(1)")).toBe(false);
  });
});
