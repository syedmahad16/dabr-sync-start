import { z } from "zod";
import { addDays, dayIn, dayStart, daysBetween, type Metric } from "@/lib/metrics";

/**
 * Reads daily totals from one GoHighLevel sub-account. Read-only, and only
 * counts leave this file: no names, numbers, emails or transcripts.
 * Specs: github.com/GoHighLevel/highlevel-api-docs, version 3.
 */
const BASE = "https://services.leadconnectorhq.com";
const MAX_PAGES = 40;
export const GHL_SCOPES = [
  "voice-ai-dashboard.readonly",
  "forms.readonly",
  "calendars.readonly",
  "calendars/events.readonly",
];

/** Safe to show to staff and to store. Never contains the token. */
export class GhlError extends Error {
  constructor(
    message: string,
    /** Busy or down: try again soon. Otherwise someone has to fix something. */
    readonly temporary: boolean,
  ) {
    super(message);
  }
}

async function get(token: string, path: string, query: Record<string, string>): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}?${new URLSearchParams(query)}`, {
      headers: { authorization: `Bearer ${token}`, version: "v3", accept: "application/json" },
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new GhlError("GoHighLevel didn't answer.", true);
  }
  if (res.status === 401)
    throw new GhlError("GoHighLevel doesn't accept the token. Paste a new one.", false);
  if (res.status === 403)
    throw new GhlError(
      `The token isn't allowed to read ${path}. Check the sub-account ID and the token's permissions.`,
      false,
    );
  if (res.status === 429) throw new GhlError("GoHighLevel's limit was reached.", true);
  if (!res.ok)
    throw new GhlError(
      `GoHighLevel answered with an error (${res.status}) for ${path}.`,
      res.status >= 500,
    );
  // Slow down before the limit (100 calls in 10 seconds) is used up.
  if (Number(res.headers.get("x-ratelimit-remaining") ?? 100) < 10)
    await new Promise((r) => setTimeout(r, 5_000));
  return res.json().catch(() => {
    throw new GhlError("GoHighLevel sent something unreadable.", true);
  });
}

function read<T>(schema: z.ZodType<T>, body: unknown, path: string): T {
  const parsed = schema.safeParse(body);
  // Better no number than a wrong one.
  if (!parsed.success) throw new GhlError(`GoHighLevel changed its answer for ${path}.`, false);
  return parsed.data;
}

/** Reads pages until it has everything, or stops with an error rather than a partial count. */
async function pages<T>(
  load: (page: number) => Promise<{ items: T[]; total: number }>,
  what: string,
): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { items, total } = await load(page);
    all.push(...items);
    if (items.length === 0 || all.length >= total) return all;
  }
  throw new GhlError(`Too many ${what} to read at once.`, false);
}

const callsSchema = z.object({
  total: z.number(),
  callLogs: z.array(
    z.object({
      id: z.string(),
      createdAt: z.string(),
      trialCall: z.boolean().nullish(),
      direction: z.string().nullish(),
      status: z.string().nullish(),
      executedCallActions: z.array(z.object({ actionType: z.string().nullish() })).nullish(),
    }),
  ),
});
const formsSchema = z.object({
  submissions: z.array(z.object({ id: z.string(), createdAt: z.string() })),
  meta: z.object({ total: z.number() }),
});
const calendarsSchema = z.object({ calendars: z.array(z.object({ id: z.string() })) });
const eventsSchema = z.object({
  events: z.array(
    z.object({
      id: z.string(),
      startTime: z.union([z.string(), z.number()]),
      appointmentStatus: z.string().nullish(),
      deleted: z.boolean().nullish(),
    }),
  ),
});

const unique = <T extends { id: string }>(items: T[]) => [
  ...new Map(items.map((i) => [i.id, i])).values(),
];

export interface DayTotal {
  day: string;
  metric: Metric;
  value: number;
}

/** Totals for every day from..to, in the business's own time zone. Zeros included. */
export async function readDays(
  account: { token: string; locationId: string; timezone: string },
  from: string,
  to: string,
): Promise<DayTotal[]> {
  const { token, locationId, timezone } = account;
  const startMs = dayStart(from, timezone);
  const endMs = dayStart(addDays(to, 1), timezone) - 1;
  const counts = new Map<string, number>();
  const count = (metric: Metric, at: string | number) => {
    const ms = new Date(at).getTime();
    if (Number.isNaN(ms)) throw new GhlError("GoHighLevel sent a date we can't read.", false);
    if (ms < startMs || ms > endMs) return;
    const key = `${metric}:${dayIn(ms, timezone)}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  };

  const calls = await pages(async (page) => {
    const path = "/voice-ai/dashboard/call-logs";
    const r = read(
      callsSchema,
      await get(token, path, {
        locationId,
        callType: "LIVE",
        startDate: String(startMs),
        endDate: String(endMs),
        transcriptFormat: "none",
        sortBy: "createdAt",
        sort: "ascend",
        page: String(page),
        pageSize: "50",
      }),
      path,
    );
    return { items: r.callLogs, total: r.total };
  }, "calls");
  for (const c of unique(calls)) {
    if (c.trialCall || c.direction !== "INBOUND" || (c.status && c.status !== "completed"))
      continue;
    count("calls", c.createdAt);
    if (c.executedCallActions?.some((a) => a.actionType === "APPOINTMENT_BOOKING"))
      count("ai_bookings", c.createdAt);
  }

  // These dates have no time zone, so ask for a day either side and sort it out here.
  const forms = await pages(async (page) => {
    const path = "/forms/submissions";
    const r = read(
      formsSchema,
      await get(token, path, {
        locationId,
        startAt: addDays(from, -1),
        endAt: addDays(to, 1),
        page: String(page),
        limit: "100",
      }),
      path,
    );
    return { items: r.submissions, total: r.meta.total };
  }, "form submissions");
  for (const f of unique(forms)) count("forms", f.createdAt);

  const { calendars } = read(
    calendarsSchema,
    await get(token, "/calendars/", { locationId }),
    "/calendars/",
  );
  const events = [];
  for (const c of calendars) {
    const r = read(
      eventsSchema,
      await get(token, "/calendars/events", {
        locationId,
        calendarId: c.id,
        startTime: String(startMs),
        endTime: String(endMs),
      }),
      "/calendars/events",
    );
    events.push(...r.events);
  }
  for (const e of unique(events))
    if (!e.deleted && e.appointmentStatus !== "cancelled" && e.appointmentStatus !== "invalid")
      count("appointments", e.startTime);

  return daysBetween(from, to).flatMap((day) =>
    (["calls", "ai_bookings", "forms", "appointments"] as const).map((metric) => ({
      day,
      metric,
      value: counts.get(`${metric}:${day}`) ?? 0,
    })),
  );
}
