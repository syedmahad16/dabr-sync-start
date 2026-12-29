import { MESSAGE_TEMPLATES } from "@/lib/messages";

/** When and what to remind a client of. One message per client, never one per step. */
export type ReminderDay = 2 | 4 | 6;
const DAY = 86_400_000;

/**
 * Which reminder is due, counted from the last time anything happened. After
 * day 6 it stops until something happens again.
 */
export function reminderDue(quietSince: number, now: number): ReminderDay | null {
  const days = (now - quietSince) / DAY;
  if (days >= 6) return 6;
  if (days >= 4) return 4;
  return days >= 2 ? 2 : null;
}

/** Monday to Friday, 9am to 5pm where the client is. */
export function isClientDaytime(now: number, timezone: string): boolean {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      weekday: "short",
      hour: "numeric",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const hour = Number(parts.hour);
  return !["Sat", "Sun"].includes(parts.weekday) && hour >= 9 && hour < 17;
}

export function reminderText(day: ReminderDay, clientName: string, steps: string[]) {
  const more = steps.length - 1;
  const requirementTitle = `“${steps[0]}”${more > 0 ? ` (and ${more} more ${more === 1 ? "step" : "steps"})` : ""}`;
  const template =
    day === 2
      ? MESSAGE_TEMPLATES.reminder_day2
      : day === 4
        ? MESSAGE_TEMPLATES.reminder_day4
        : MESSAGE_TEMPLATES.escalation_day6;
  return {
    subject: `Your DABR setup: ${steps.length} ${steps.length === 1 ? "step" : "steps"} waiting for you`,
    text: template({ firstName: clientName, requirementTitle }).trim(),
  };
}
