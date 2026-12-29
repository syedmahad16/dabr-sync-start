/**
 * Connects onboarding answers to the client's shared record: reads locations,
 * hours and services out of a step, matches them to what is on record, and
 * pre-fills the steps that ask for the same thing.
 */
import {
  describeWeek,
  hoursSchema,
  WEEKDAYS,
  type Hours,
  type Period,
  type Weekday,
} from "@/lib/business-details";
import { NO_SERVICES, parseGroup, parseHours, PICK_FOR_ME } from "@/lib/requirement-content";

type Week = Record<Weekday, Period[]>;

// Reading hours ----------------------------------------------------------------

const DAY_WORD =
  "(?:mon(?:day)?s?|tue(?:s|sday|sdays)?|wed(?:nesday)?s?|thu(?:r|rs|rsday|rsdays)?|fri(?:day)?s?|sat(?:urday)?s?|sun(?:day)?s?)";
const DAY_GROUP = new RegExp(
  `\\b(?:daily|every ?day|weekdays|weekends|${DAY_WORD}(?:\\s*(?:-|,|&|/|and)\\s*${DAY_WORD})*)\\b`,
  "g",
);
const TIME = "(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?";
const TIMES = new RegExp(`${TIME}\\s*-\\s*${TIME}`, "g");

const dayIndex = (word: string) => WEEKDAYS.indexOf(word.slice(0, 3) as Weekday);

function daysIn(group: string): number[] | null {
  if (/^(daily|every ?day)$/.test(group)) return [0, 1, 2, 3, 4, 5, 6];
  if (group === "weekdays") return [0, 1, 2, 3, 4];
  if (group === "weekends") return [5, 6];
  const out: number[] = [];
  const parts = group.split(/\s*(,|&|\/|\band\b)\s*/).filter((p) => !/^(,|&|\/|and)$/.test(p));
  for (const part of parts) {
    const ends = part.split(/\s*-\s*/).map(dayIndex);
    if (ends.length > 2 || ends.includes(-1)) return null;
    const [from, to = from] = ends;
    for (let i = from; ; i = (i + 1) % 7) {
      out.push(i);
      if (i === to) break;
    }
  }
  return out;
}

function toClock(h: string, m: string | undefined, half: string | undefined): string | null {
  let hour = Number(h);
  if (half) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (half === "pm" ? 12 : 0);
  } else if (!m || h.length !== 2) {
    return null; // "9" or "9:00" could be morning or evening: don't guess
  }
  if (hour > 23 || Number(m ?? 0) > 59) return null;
  return `${String(hour).padStart(2, "0")}:${m ?? "00"}`;
}

/**
 * Reads hours a client typed, like "Mon–Fri 9am–7pm, Sat 10am–4pm, Sun closed".
 * Returns null whenever any part is unclear, so a person enters them instead.
 * notMentioned: days left out of the text, which are taken as closed.
 */
export function parseHoursText(
  text: string | null | undefined,
): { weekly: Week; notMentioned: Weekday[] } | null {
  const t = (text ?? "")
    .toLowerCase()
    .replace(/\(next day\)/g, " ")
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/\b(\d{1,2}(?::\d{2})?)\s*([ap])\.?\s?m\b\.?/g, "$1$2m")
    .replace(/\b(?:12\s*)?noon\b/g, "12pm")
    .replace(/\b(?:12\s*)?midnight\b/g, "12am")
    .replace(/\s*\b(?:to|until|till|through|thru)\b\s*/g, "-")
    .replace(/\b(?:open\s+)?(?:24\/7|24\s*(?:hours|hrs)|all day)\b/g, "allday")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return null;
  if (t === "allday")
    return {
      weekly: Object.fromEntries(
        WEEKDAYS.map((d) => [d, [{ open: "00:00", close: "24:00" }]]),
      ) as Week,
      notMentioned: [],
    };

  const groups = [...t.matchAll(DAY_GROUP)];
  if (groups.length === 0 || t.slice(0, groups[0].index).trim()) return null;
  const week = new Map<number, Period[]>();
  for (const [i, g] of groups.entries()) {
    const days = daysIn(g[0]);
    if (!days) return null;
    const spec = t
      .slice(g.index + g[0].length, groups[i + 1]?.index ?? t.length)
      .replace(/^\s*[:,-]\s*/, "");
    const periods: Period[] = [];
    let bad = false;
    const rest = spec.replace(TIMES, (_, h1, m1, a1, h2, m2, a2) => {
      const open = toClock(h1, m1, a1);
      const close = toClock(h2, m2, a2);
      if (!open || !close || Boolean(a1) !== Boolean(a2)) bad = true;
      else periods.push({ open, close });
      return " ";
    });
    const words = rest.replace(/[\s,;.&/|]|\band\b/g, "");
    if (bad) return null;
    if (words === "allday" && periods.length === 0) periods.push({ open: "00:00", close: "24:00" });
    else if (words === "closed" && periods.length === 0) periods.length = 0;
    else if (words || periods.length === 0) return null; // e.g. "by appointment"
    for (const d of days) {
      if (week.has(d)) return null;
      week.set(d, periods);
    }
  }
  const weekly = Object.fromEntries(WEEKDAYS.map((d, i) => [d, week.get(i) ?? []])) as Week;
  const valid = hoursSchema.safeParse({ weekly, closures: [] });
  if (!valid.success) return null;
  return { weekly: valid.data.weekly, notMentioned: WEEKDAYS.filter((_, i) => !week.has(i)) };
}

/** The same wording parseHoursText() reads back. */
export const hoursToText = (weekly: Week) => describeWeek(weekly).join("\n");

// Time zones -------------------------------------------------------------------

const ZONES: Array<[id: string, label: string, pattern: RegExp]> = [
  ["America/New_York", "US Eastern", /\b(eastern|est|edt|et|new york)\b/i],
  ["America/Chicago", "US Central", /\b(central|cst|cdt|ct|chicago)\b/i],
  ["America/Phoenix", "US Arizona", /\b(arizona|phoenix)\b/i],
  ["America/Denver", "US Mountain", /\b(mountain|mst|mdt|mt|denver)\b/i],
  ["America/Los_Angeles", "US Pacific", /\b(pacific|pst|pdt|pt|los angeles)\b/i],
  ["America/Anchorage", "US Alaska", /\b(alaska|akst|akdt|anchorage)\b/i],
  ["Pacific/Honolulu", "US Hawaii", /\b(hawaii|hst|honolulu)\b/i],
];

export const TIMEZONE_LABELS = ZONES.map(([, label]) => label);

export function parseTimezoneText(text: string | null | undefined): string | null {
  const t = (text ?? "").trim();
  if (!t) return null;
  if (/^[A-Za-z_]+\/[A-Za-z_/+-]+$/.test(t)) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: t });
      return t;
    } catch {
      return null;
    }
  }
  const hits = ZONES.filter(([, , re]) => re.test(t.replace(/_/g, " ")));
  return hits.length === 1 ? hits[0][0] : null;
}

export const timezoneToText = (id: string) => ZONES.find(([z]) => z === id)?.[1] ?? id;

// Matching names -----------------------------------------------------------------

const SHORT: Record<string, string> = {
  st: "street",
  str: "street",
  ave: "avenue",
  av: "avenue",
  rd: "road",
  blvd: "boulevard",
  dr: "drive",
  ln: "lane",
  hwy: "highway",
  pkwy: "parkway",
  sq: "square",
  n: "north",
  s: "south",
  e: "east",
  w: "west",
};
const words = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’]/g, "")
    .replace(/&/g, " and ")
    .split(/[^a-z0-9]+/)
    .filter((w) => w && w !== "the")
    .map((w) => SHORT[w] ?? w);
/** "Main St." and "main street" give the same key. */
export const nameKey = (name: string) => words(name).join(" ");

const GENERIC = new Set([
  ...["street", "avenue", "road", "boulevard", "drive", "lane", "highway", "parkway", "square"],
  ...["north", "south", "east", "west", "location", "office", "branch", "shop", "store", "and"],
]);

export type LocationMatch =
  | { status: "match"; id: string }
  | { status: "new" }
  /** Looks like one on record, but a person has to say. */
  | { status: "unclear"; candidates: string[] };

export function matchLocation(
  typed: string,
  onRecord: ReadonlyArray<{ id: string; name: string }>,
): LocationMatch {
  const key = nameKey(typed);
  if (!key) {
    if (onRecord.length === 0) return { status: "new" };
    if (onRecord.length === 1) return { status: "match", id: onRecord[0].id };
    return { status: "unclear", candidates: onRecord.map((l) => l.id) };
  }
  const same = onRecord.filter((l) => nameKey(l.name) === key);
  if (same.length === 1) return { status: "match", id: same[0].id };
  if (same.length > 1) return { status: "unclear", candidates: same.map((l) => l.id) };
  const mine = words(typed).filter((w) => !GENERIC.has(w));
  const close = onRecord.filter((l) => {
    const theirs = new Set(words(l.name));
    return mine.some((w) => theirs.has(w));
  });
  return close.length
    ? { status: "unclear", candidates: close.map((l) => l.id) }
    : { status: "new" };
}

// Steps ----------------------------------------------------------------------------

export interface TypedDetails {
  locations: Array<{
    name: string;
    timezone: string;
    hours: string;
    address?: string;
    phone?: string;
    /** Only when the step asks for them. */
    closures?: Hours["closures"];
    /** Service names; "all" when every service is offered. */
    services?: string[] | "all";
  }>;
  services: Array<{
    name: string;
    price: string;
    duration: string;
    description?: string;
    anything_else?: string;
  }>;
  voice?: string;
  languages?: string[];
}

/** Which list in which step holds shared details. */
const STEP_GROUPS: Record<
  string,
  { field: string; holds: "hours" | "names" | "services" | "locations" }
> = {
  "biz.services": { field: "services", holds: "services" },
  "biz.locations": { field: "locations", holds: "locations" },
  // The four below are only on older projects.
  "voice.business_hours": { field: "hours", holds: "hours" },
  "chat.hours_and_handoff": { field: "hours", holds: "hours" },
  "voice.numbers": { field: "lines", holds: "names" },
  "voice.ring_order": { field: "routing", holds: "names" },
  "booking.ids": { field: "locations", holds: "names" },
  "voice.knowledge_base": { field: "services", holds: "services" },
  "chat.knowledge_base": { field: "services", holds: "services" },
};

export const sharesDetails = (templateKey: string | null | undefined): boolean =>
  Boolean(
    templateKey &&
    (STEP_GROUPS[templateKey] || ["voice.voice_choice", "biz.languages"].includes(templateKey)),
  );

/** What a client typed in one step that belongs in the shared record. */
export function typedDetails(
  templateKey: string | null | undefined,
  fields: Record<string, string>,
): TypedDetails {
  const group = templateKey ? STEP_GROUPS[templateKey] : undefined;
  const out: TypedDetails = { locations: [], services: [] };
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const list = (v: unknown) => str(v).split("\n").filter(Boolean);
  if (templateKey === "voice.voice_choice" && str(fields.voice)) out.voice = str(fields.voice);
  if (templateKey === "biz.languages" && str(fields.languages))
    out.languages = list(fields.languages);
  if (!group) return out;
  for (const row of parseGroup(fields[group.field])) {
    if (group.holds === "services") {
      if (str(row.name))
        out.services.push({
          name: str(row.name),
          price: str(row.price),
          duration: str(row.duration),
          ...(str(row.description) ? { description: str(row.description) } : {}),
          ...(str(row.anything_else) ? { anything_else: str(row.anything_else) } : {}),
        });
    } else if (group.holds === "locations") {
      const hours = parseHours(row.hours);
      if (!str(row.location)) continue;
      out.locations.push({
        name: str(row.location),
        timezone: str(row.timezone),
        hours: hours ? hoursToText(hours.weekly) : "",
        address: str(row.address),
        phone: str(row.phone),
        closures: hours?.closures ?? [],
        services: !str(row.services)
          ? "all"
          : row.services === NO_SERVICES
            ? []
            : list(row.services),
      });
    } else if (str(row.location) || str(row.hours)) {
      out.locations.push({
        name: str(row.location),
        timezone: str(row.timezone),
        hours: group.holds === "hours" ? str(row.hours) : "",
      });
    }
  }
  return out;
}

/** Adds what was typed in other steps to what's on record. The record wins. */
export function mergeKnown(onRecord: TypedDetails, answers: TypedDetails[]): TypedDetails {
  const known: TypedDetails = {
    locations: onRecord.locations.map((l) => ({ ...l })),
    services: onRecord.services.map((s) => ({ ...s })),
  };
  for (const a of answers) {
    for (const l of a.locations) {
      const have = known.locations.find((k) => nameKey(k.name) === nameKey(l.name));
      if (!have) known.locations.push({ ...l });
      else {
        have.hours ||= l.hours;
        have.timezone ||= l.timezone;
        have.address ||= l.address;
        have.phone ||= l.phone;
        have.closures ??= l.closures;
        have.services ??= l.services;
      }
    }
    for (const s of a.services)
      if (!known.services.some((k) => nameKey(k.name) === nameKey(s.name)))
        known.services.push({ ...s });
  }
  return known;
}

/** Typed hours in the form's own format, or nothing when they can't be read. */
function hoursToJson(text: string, closures: Hours["closures"] | undefined): string {
  const read = parseHoursText(text);
  return read ? JSON.stringify({ weekly: read.weekly, closures: closures ?? [] }) : "";
}

/** Fills the lists of a step from what we know, so nothing is typed twice. */
export function prefillShared(
  templateKey: string | null | undefined,
  known: TypedDetails,
): Record<string, string> {
  if (templateKey === "voice.voice_choice" && known.voice) return { voice: known.voice };
  if (templateKey === "biz.languages" && known.languages?.length)
    return { languages: known.languages.join("\n") };
  const group = templateKey ? STEP_GROUPS[templateKey] : undefined;
  if (!group) return {};
  const rows =
    group.holds === "services"
      ? known.services.map((s) => ({
          name: s.name,
          price: s.price,
          duration: s.duration,
          description: s.description ?? "",
          anything_else: s.anything_else ?? "",
        }))
      : known.locations.map((l) =>
          group.holds === "hours"
            ? { location: l.name, timezone: l.timezone, hours: l.hours }
            : group.holds === "locations"
              ? {
                  location: l.name,
                  timezone: l.timezone,
                  address: l.address ?? "",
                  phone: l.phone ?? "",
                  hours: hoursToJson(l.hours, l.closures),
                  services: Array.isArray(l.services) ? l.services.join("\n") || NO_SERVICES : "",
                }
              : { location: l.name },
        );
  if (rows.length === 0) return {};
  const filled = rows.map((r) => Object.fromEntries(Object.entries(r).filter(([, v]) => v)));
  return { [group.field]: JSON.stringify(filled) };
}

// Review ------------------------------------------------------------------------------

export interface DetailPlan {
  locations: Array<{
    typedName: string;
    match: LocationMatch;
    timezone: string | null;
    hoursText: string;
    /** Null when there were no hours, or they couldn't be read for certain. */
    weekly: Week | null;
    notMentioned: Weekday[];
    /** New values, or null to leave what's on record alone. */
    address: string | null;
    phone: string | null;
    closures: Hours["closures"] | null;
    /** Ids of the services offered here, or null when the step doesn't say. */
    serviceIds: string[] | null;
    /** Named by the client but not on record yet. */
    unknownServices: string[];
  }>;
  services: Array<{
    name: string;
    priceNote: string | null;
    description: string | null;
    anythingElse: string | null;
    /** The service on record with this name, if any. */
    id: string | null;
  }>;
  /** Voice and languages, when the step asked for them and they changed. */
  settings: { voice?: string | null; languages?: string[] } | null;
}

export const planIsEmpty = (p: DetailPlan) =>
  p.locations.length === 0 && p.services.length === 0 && !p.settings;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const sameWeek = (a: Week, b: Week) =>
  WEEKDAYS.every((d) => JSON.stringify(a[d]) === JSON.stringify(b[d]));

/**
 * What verifying a step would save. Details that already match the record are
 * left out, so an empty plan means there is nothing to ask staff.
 */
export function planDetails(
  typed: TypedDetails,
  onRecord: {
    locations: ReadonlyArray<{
      id: string;
      name: string;
      timezone: string;
      hours: Hours | null;
      address?: string | null;
      phone?: string | null;
      serviceIds?: string[];
    }>;
    services: ReadonlyArray<{
      id: string;
      name: string;
      price_note: string | null;
      description?: string | null;
      anything_else?: string | null;
      active?: boolean;
    }>;
    settings?: { voice: string | null; languages: string[] } | null;
  },
): DetailPlan {
  const plan: DetailPlan = { locations: [], services: [], settings: null };
  const offered = onRecord.services.filter((s) => s.active !== false);
  for (const l of typed.locations) {
    const match = matchLocation(l.name, onRecord.locations);
    const read = parseHoursText(l.hours);
    const live =
      match.status === "match" ? onRecord.locations.find((x) => x.id === match.id) : undefined;
    const timezone = parseTimezoneText(l.timezone);
    const hoursSettled =
      !l.hours || Boolean(read && live?.hours && sameWeek(read.weekly, live.hours.weekly));
    const zoneSettled = !l.timezone || timezone === live?.timezone;
    const address = l.address && l.address !== (live?.address ?? "") ? l.address : null;
    const phone = l.phone && l.phone !== (live?.phone ?? "") ? l.phone : null;
    const closures =
      l.closures && !same(l.closures, live?.hours?.closures ?? []) ? l.closures : null;
    let serviceIds: string[] | null = null;
    const unknownServices: string[] = [];
    if (l.services) {
      const names = l.services === "all" ? offered.map((s) => s.name) : l.services;
      const ids: string[] = [];
      for (const n of names) {
        const found = offered.find((s) => nameKey(s.name) === nameKey(n));
        if (found) ids.push(found.id);
        else unknownServices.push(n);
      }
      ids.sort();
      if (!same(ids, [...(live?.serviceIds ?? [])].sort())) serviceIds = ids;
    }
    if (
      live &&
      hoursSettled &&
      zoneSettled &&
      !address &&
      !phone &&
      !closures &&
      !serviceIds &&
      unknownServices.length === 0
    )
      continue;
    plan.locations.push({
      typedName: l.name,
      match,
      timezone,
      hoursText: l.hours,
      weekly: read?.weekly ?? null,
      notMentioned: read?.notMentioned ?? [],
      address,
      phone,
      closures,
      serviceIds,
      unknownServices,
    });
  }
  for (const s of typed.services) {
    const live = onRecord.services.find((x) => nameKey(x.name) === nameKey(s.name));
    const settled = (typedValue: string | undefined, now: string | null | undefined) =>
      !typedValue || typedValue === (now ?? "");
    if (
      live &&
      settled(s.price, live.price_note) &&
      settled(s.description, live.description) &&
      settled(s.anything_else, live.anything_else)
    )
      continue;
    plan.services.push({
      name: live?.name ?? s.name,
      priceNote: s.price || null,
      description: s.description || (s.duration && !live ? `Duration: ${s.duration}` : null),
      anythingElse: s.anything_else || null,
      id: live?.id ?? null,
    });
  }
  const now = onRecord.settings;
  const voice = typed.voice === PICK_FOR_ME ? null : typed.voice;
  if (typed.voice !== undefined && voice !== (now?.voice ?? null))
    plan.settings = { ...plan.settings, voice };
  if (typed.languages && !same(typed.languages, now?.languages ?? []))
    plan.settings = { ...plan.settings, languages: typed.languages };
  return plan;
}
