/** The rules for requests. The database runs the queue; this file decides which moves exist. */

export const TICKET_STATUSES = [
  "submitted",
  "queued",
  "in_progress",
  "waiting_on_client",
  "done",
  "cancelled",
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_SIZES = ["quick", "standard", "large"] as const;
export type TicketSize = (typeof TICKET_SIZES)[number];
export type TicketKind = "request" | "detail_change";

/**
 * What a person may do. "queued" to "in_progress" is missing on purpose: the
 * queue starts work by itself when a slot is free.
 */
const MOVES: Record<TicketStatus, readonly TicketStatus[]> = {
  submitted: ["queued", "waiting_on_client", "done", "cancelled"],
  queued: ["waiting_on_client", "done", "cancelled"],
  in_progress: ["queued", "waiting_on_client", "done", "cancelled"],
  waiting_on_client: ["queued", "done", "cancelled"],
  done: ["queued"],
  cancelled: [],
};

export function canMove(
  from: TicketStatus,
  to: TicketStatus,
  who: "staff" | "client",
  kind: TicketKind = "request",
): boolean {
  // Clients can only take back something we haven't started.
  if (who === "client") return to === "cancelled" && (from === "submitted" || from === "queued");
  // A finished detail change is live: it is reverted, not reopened.
  if (kind === "detail_change" && from === "done") return false;
  return MOVES[from].includes(to);
}

export const isOpenTicket = (s: TicketStatus) => s !== "done" && s !== "cancelled";

/** Starting points for the estimate, in business days. Staff can change them. */
export const DEFAULT_ESTIMATE: Record<TicketSize, number> = { quick: 1, standard: 2, large: 5 };

export const STAFF_STATUS_LABELS: Record<TicketStatus, string> = {
  submitted: "New",
  queued: "Up next",
  in_progress: "In progress",
  waiting_on_client: "Waiting on client",
  done: "Done",
  cancelled: "Cancelled",
};

export const SIZE_LABELS: Record<TicketSize, string> = {
  quick: "Quick",
  standard: "Standard",
  large: "Large",
};

/** The only groups a client sees. */
export const CLIENT_GROUPS = ["working", "waiting", "next", "done"] as const;
export type ClientGroup = (typeof CLIENT_GROUPS)[number];
export const CLIENT_GROUP_LABELS: Record<ClientGroup, string> = {
  working: "Being worked on",
  waiting: "Waiting on you",
  next: "Up next",
  done: "Done",
};
export function clientGroup(s: TicketStatus): ClientGroup {
  if (s === "in_progress") return "working";
  if (s === "waiting_on_client") return "waiting";
  return s === "submitted" || s === "queued" ? "next" : "done";
}

export const estimateText = (days: number) =>
  `About ${days} business ${days === 1 ? "day" : "days"} of work`;

/** Moves one item a place up or down. */
export function shifted<T>(list: readonly T[], from: number, by: -1 | 1): T[] {
  const to = from + by;
  if (!list[from] || !list[to]) return [...list];
  const next = [...list];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

export const REQUEST_SECRET_WARNING =
  "This looks like it has a password, code or card number in it, so we didn't send or save it. Please take it out and try again. If we need access to something, we'll ask you to invite us instead.";
