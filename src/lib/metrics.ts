import { realTime, wallClock } from "@/lib/business-time";

/** The numbers on the Performance page. The definition is what clients read. */
export const METRICS = ["calls", "ai_bookings", "forms", "appointments"] as const;
export type Metric = (typeof METRICS)[number];
export const METRIC_INFO: Record<Metric, { label: string; definition: string; source: string }> = {
  calls: {
    label: "Calls answered by your AI",
    definition: "Incoming calls your AI picked up and finished. Test calls don't count.",
    source: "the Voice AI call logs. Count inbound calls that completed, without test calls.",
  },
  ai_bookings: {
    label: "Appointments booked on a call",
    definition: "Incoming calls where your AI booked an appointment before hanging up.",
    source: "the Voice AI call logs. Count inbound calls where the agent booked an appointment.",
  },
  forms: {
    label: "Forms filled in",
    definition: "Times someone sent a form on your website or landing pages.",
    source: "form submissions, for all forms together.",
  },
  appointments: {
    label: "Appointments",
    definition: "Appointments that took place or were due that day. Cancelled ones don't count.",
    source:
      "calendar appointments by start time, in all calendars. Leave out cancelled and invalid.",
  },
};

const DAY = 86_400_000;
export const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) =>
  Array.from(
    { length: Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1) },
    (_, i) => addDays(from, i),
  );
/** The calendar day a moment falls on, in a time zone. */
export const dayIn = (at: number, timezone: string) =>
  new Date(wallClock(at, timezone)).toISOString().slice(0, 10);
/** The moment a day starts in a time zone. */
export const dayStart = (day: string, timezone: string) =>
  realTime(Date.parse(`${day}T00:00:00Z`), timezone);

export interface DayValue {
  connectionId: string;
  day: string;
  metric: Metric;
  value: number;
}

export interface MetricSummary {
  metric: Metric;
  /** Null: nothing is known for this period yet. */
  total: number | null;
  /** Null: the period before isn't complete, so there's nothing fair to compare. */
  previous: number | null;
  days: Array<{ day: string; value: number | null }>;
}

/** Adds up stored days, and tells zero apart from "we don't know". */
export function summarize(
  rows: readonly DayValue[],
  connectionIds: readonly string[],
  /** The last complete day. */
  until: string,
  length: number,
): MetricSummary[] {
  const wanted = new Set(connectionIds);
  const from = addDays(until, 1 - length);
  const now = daysBetween(from, until);
  const before = daysBetween(addDays(from, -length), addDays(from, -1));
  return METRICS.map((metric) => {
    const byDay = new Map<string, number[]>();
    for (const r of rows)
      if (r.metric === metric && wanted.has(r.connectionId))
        byDay.set(r.day, [...(byDay.get(r.day) ?? []), r.value]);
    const sum = (day: string) => byDay.get(day)?.reduce((a, b) => a + b, 0) ?? null;
    const add = (days: string[]) => days.reduce((a, d) => a + (sum(d) ?? 0), 0);
    const complete = wanted.size > 0 && before.every((d) => byDay.get(d)?.length === wanted.size);
    return {
      metric,
      total: now.some((d) => byDay.has(d)) ? add(now) : null,
      previous: complete ? add(before) : null,
      days: now.map((day) => ({ day, value: sum(day) })),
    };
  });
}

/** "12 more than the 30 days before". */
export function changeText(s: Pick<MetricSummary, "total" | "previous">, length: number): string {
  if (s.total === null) return "";
  if (s.previous === null) return "No earlier period to compare with yet";
  const diff = s.total - s.previous;
  return diff === 0
    ? `Same as the ${length} days before`
    : `${Math.abs(diff)} ${diff > 0 ? "more" : "fewer"} than the ${length} days before`;
}
