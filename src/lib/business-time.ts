/**
 * Counts working time: weekdays, between DABR's opening and closing hours, minus
 * holidays. One business day is one full working day, so a request sent late on
 * Friday has used no time by Monday morning.
 */
export interface WorkSettings {
  timezone: string;
  /** HH:MM */
  dayStart: string;
  dayEnd: string;
  /** MM-DD for every year, YYYY-MM-DD for one year. */
  holidays: string[];
}

const DAY_MS = 86_400_000;
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

export const workdayMs = (s: WorkSettings) => (mins(s.dayEnd) - mins(s.dayStart)) * 60_000;

const formats = new Map<string, Intl.DateTimeFormat>();
/** The wall clock in a time zone, written as if it were UTC. */
export function wallClock(at: number, timezone: string): number {
  let f = formats.get(timezone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formats.set(timezone, f);
  }
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

/** The real moment a wall clock shows a time. Tried twice, for clock changes. */
export function realTime(wall: number, timezone: string): number {
  const guess = wall - (wallClock(wall, timezone) - wall);
  return guess - (wallClock(guess, timezone) - wall);
}

export function isWorkday(date: string, s: WorkSettings): boolean {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return (
    day !== 0 && day !== 6 && !s.holidays.includes(date) && !s.holidays.includes(date.slice(5))
  );
}

/** Working milliseconds between two moments. */
export function workingMs(from: number, to: number, s: WorkSettings): number {
  let total = 0;
  const last = wallClock(to, s.timezone);
  for (
    let day = Math.floor(wallClock(from, s.timezone) / DAY_MS) * DAY_MS;
    day <= last;
    day += DAY_MS
  ) {
    if (!isWorkday(new Date(day).toISOString().slice(0, 10), s)) continue;
    const open = realTime(day + mins(s.dayStart) * 60_000, s.timezone);
    const close = realTime(day + mins(s.dayEnd) * 60_000, s.timezone);
    total += Math.max(0, Math.min(to, close) - Math.max(from, open));
  }
  return total;
}

export interface StatusChange {
  to: string;
  at: string;
}

/** Working time spent in progress. Waiting on the client or in the queue doesn't count. */
export function workedMs(changes: readonly StatusChange[], now: number, s: WorkSettings): number {
  return changes.reduce((sum, c, i) => {
    if (c.to !== "in_progress") return sum;
    const next = changes[i + 1];
    return sum + workingMs(Date.parse(c.at), next ? Date.parse(next.at) : now, s);
  }, 0);
}

/** "3h", "1 day", "2 days 4h", in working time. */
export function workingTimeText(ms: number, s: WorkSettings): string {
  const day = workdayMs(s);
  const hours = Math.round(ms / 3_600_000);
  const perDay = day / 3_600_000;
  const d = Math.floor(hours / perDay);
  const h = Math.round(hours - d * perDay);
  if (d === 0) return ms > 0 && h === 0 ? "under 1h" : `${h}h`;
  return `${d} ${d === 1 ? "day" : "days"}${h ? ` ${h}h` : ""}`;
}
