import { z } from "zod";

/** Shapes and rules for a client's hours, services, locations and settings. */

export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export const WEEKDAY_LABELS: Record<Weekday, string> = {
  mon: "Mon",
  tue: "Tue",
  wed: "Wed",
  thu: "Thu",
  fri: "Fri",
  sat: "Sat",
  sun: "Sun",
};

const DAY = 24 * 60;
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

const openTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 09:00.");
/** "24:00" means midnight at the end of the day. */
const closeTime = z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/, "Use a time like 17:00.");

const period = z
  .object({ open: openTime, close: closeTime })
  .refine((p) => p.open !== p.close, "Opening and closing time can't be the same.");
export type Period = z.infer<typeof period>;

/** Closing at or before opening means it closes the next day. */
export const closesNextDay = (p: Period) => minutes(p.close) < minutes(p.open);

const weekly = z
  .object(
    Object.fromEntries(WEEKDAYS.map((d) => [d, z.array(period).max(6)])) as Record<
      Weekday,
      z.ZodArray<typeof period>
    >,
  )
  .superRefine((week, ctx) => {
    // Lay the week out on one line, so late nights are checked against the next morning.
    const spans = WEEKDAYS.flatMap((day, i) =>
      week[day].map((p) => {
        const start = i * DAY + minutes(p.open);
        return { day, start, end: i * DAY + minutes(p.close) + (closesNextDay(p) ? DAY : 0) };
      }),
    ).sort((a, b) => a.start - b.start);
    spans.forEach((s, i) => {
      const next = spans[i + 1] ?? (spans[0] && { ...spans[0], start: spans[0].start + 7 * DAY });
      if (next && s.end > next.start)
        ctx.addIssue({
          code: "custom",
          path: [next.day],
          message: `The hours overlap on ${WEEKDAY_LABELS[next.day]}.`,
        });
    });
  })
  .transform(
    (week) =>
      Object.fromEntries(
        WEEKDAYS.map((d) => [d, [...week[d]].sort((a, b) => a.open.localeCompare(b.open))]),
      ) as Record<Weekday, Period[]>,
  );

const isRealDate = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
};

export const hoursSchema = z.object({
  weekly,
  closures: z
    .array(
      z.object({
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date for each closure.")
          .refine(isRealDate, "That date doesn't exist."),
        note: z.string().trim().max(200).default(""),
      }),
    )
    .max(100)
    .refine((c) => new Set(c.map((x) => x.date)).size === c.length, "A date is listed twice.")
    .transform((c) => [...c].sort((a, b) => a.date.localeCompare(b.date))),
});
export type Hours = z.infer<typeof hoursSchema>;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

const timezone = z.string().refine((tz) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    // Needs a real place: "EST" would ignore daylight saving.
    return tz.includes("/") || tz === "UTC";
  } catch {
    return false;
  }
}, "Choose a time zone.");

export const locationSchema = z.object({
  name: z.string().trim().min(1, "Give the location a name.").max(120),
  address: optionalText(400),
  phone: optionalText(40),
  timezone,
  active: z.boolean().default(true),
});
export type LocationDetails = z.infer<typeof locationSchema>;

export const serviceSchema = z.object({
  name: z.string().trim().min(1, "Give the service a name.").max(160),
  description: optionalText(2000),
  price_note: optionalText(500),
  anything_else: optionalText(2000),
  active: z.boolean().default(true),
});
export type ServiceDetails = z.infer<typeof serviceSchema>;

export const locationServicesSchema = z
  .array(z.string().uuid())
  .max(500)
  .transform((ids) => Array.from(new Set(ids)).sort());

export const settingsSchema = z.object({
  voice: optionalText(80),
  languages: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  logo_url: z
    .string()
    .trim()
    .max(1000)
    .regex(/^https:\/\//i, "Use a link that starts with https://")
    .nullish()
    .transform((v) => v || null),
});
export type ClientSettings = z.infer<typeof settingsSchema>;

/** Every kind of detail that is versioned, with the rules it must pass. */
export const DETAIL_SCHEMAS = {
  location: locationSchema,
  hours: hoursSchema,
  service: serviceSchema,
  location_services: locationServicesSchema,
  settings: settingsSchema,
} as const;
export type DetailKind = keyof typeof DETAIL_SCHEMAS;
export type DetailValue<K extends DetailKind> = z.output<(typeof DETAIL_SCHEMAS)[K]>;
export type DetailInput<K extends DetailKind> = z.input<(typeof DETAIL_SCHEMAS)[K]>;

function clock(t: string): string {
  const m = minutes(t) % DAY;
  if (m === 0) return "midnight";
  if (m === DAY / 2) return "noon";
  const h = Math.floor(m / 60);
  const min = m % 60 ? `:${String(m % 60).padStart(2, "0")}` : "";
  return `${h % 12 || 12}${min}${h < 12 ? "am" : "pm"}`;
}

export function describePeriods(periods: Period[]): string {
  if (periods.length === 0) return "Closed";
  return periods
    .map((p) =>
      p.open === "00:00" && p.close === "24:00"
        ? "Open 24 hours"
        : `${clock(p.open)} to ${clock(p.close)}${closesNextDay(p) && p.close !== "00:00" ? " (next day)" : ""}`,
    )
    .join(", ");
}

/** One line per run of equal days, e.g. "Mon to Fri: 9am to 5pm". */
export function describeWeek(week: Record<Weekday, Period[]>): string[] {
  const runs: Array<{ from: Weekday; to: Weekday; text: string }> = [];
  for (const d of WEEKDAYS) {
    const text = describePeriods(week[d]);
    const last = runs.at(-1);
    if (last?.text === text) last.to = d;
    else runs.push({ from: d, to: d, text });
  }
  return runs.map((r) =>
    r.from === r.to
      ? `${WEEKDAY_LABELS[r.from]}: ${r.text}`
      : `${WEEKDAY_LABELS[r.from]} to ${WEEKDAY_LABELS[r.to]}: ${r.text}`,
  );
}

const text = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : String(v));
const LABELS: Record<string, string> = {
  name: "Name",
  address: "Address",
  phone: "Phone",
  timezone: "Time zone",
  description: "Description",
  price_note: "Price note",
  anything_else: "Anything else",
  voice: "AI voice",
  logo_url: "Logo",
};

/** A saved value as short lines of plain words, for history and conflicts. */
export function describeDetail(
  kind: DetailKind,
  value: unknown,
  serviceNames: ReadonlyMap<string, string>,
): string[] {
  if (value === null || value === undefined) return ["Nothing set"];
  if (kind === "location_services") {
    const ids = value as string[];
    return ids.length
      ? ids.map((id) => serviceNames.get(id) ?? "Unknown service")
      : ["No services"];
  }
  if (kind === "hours") {
    const h = value as Hours;
    return [
      ...describeWeek(h.weekly),
      ...h.closures.map((c) => `Closed ${c.date}${c.note ? ` (${c.note})` : ""}`),
    ];
  }
  const v = value as Record<string, unknown>;
  const lines = Object.entries(LABELS)
    .filter(([k]) => k in v)
    .map(([k, label]) => `${label}: ${text(v[k])}`);
  if (Array.isArray(v.languages)) lines.push(`Languages: ${v.languages.join(", ") || "—"}`);
  if (v.active === false) lines.push("Switched off");
  return lines;
}

/** Only the lines that differ, so a long record shows just what changed. */
export function describeChange(
  kind: DetailKind,
  before: unknown,
  after: unknown,
  serviceNames: ReadonlyMap<string, string>,
): { before: string[]; after: string[] } {
  const a = describeDetail(kind, before, serviceNames);
  const b = describeDetail(kind, after, serviceNames);
  return { before: a.filter((l) => !b.includes(l)), after: b.filter((l) => !a.includes(l)) };
}

export const DETAIL_LABELS: Record<DetailKind, string> = {
  location: "location details",
  hours: "opening hours",
  service: "service",
  location_services: "services offered",
  settings: "settings",
};

/** The text of a value, with keys in a fixed order, so equal values match. */
export function canonical(v: unknown): string {
  return JSON.stringify(v, (_, x: unknown) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)))
      : x,
  );
}
