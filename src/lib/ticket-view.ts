import { clientText } from "@/lib/client-brand";
import { describeChange, DETAIL_LABELS, type DetailKind } from "@/lib/business-details";
import {
  canMove,
  clientGroup,
  estimateText,
  isOpenTicket,
  type ClientGroup,
  type TicketKind,
  type TicketSize,
  type TicketStatus,
} from "@/lib/tickets";

/** One changed detail inside a detail-change request. */
export interface DetailChange {
  kind: DetailKind;
  id: string;
  subject: string;
  before: unknown;
  after: unknown;
}

export interface TicketRow {
  id: string;
  client_id: string;
  number: number;
  title: string;
  details: string;
  links: string[];
  wanted_by: string | null;
  kind: TicketKind;
  changes: DetailChange[];
  size: TicketSize;
  status: TicketStatus;
  queue_position: number;
  started: boolean;
  estimate_days: number;
  during_onboarding: boolean;
  created_by_name: string;
  created_at: string;
  first_response_at: string | null;
  last_client_message_at: string | null;
  last_staff_message_at: string | null;
  closed_at: string | null;
}
export interface MessageRow {
  id: number;
  from_staff: boolean;
  author_id: string | null;
  author_name: string;
  body: string;
  created_at: string;
}
export interface EventRow {
  id: number;
  type: "status" | "order" | "estimate" | "size" | "reverted";
  from_value: string | null;
  to_value: string | null;
  actor_name: string;
  created_at: string;
}

export interface ChangeLines {
  key: string;
  title: string;
  before: string[];
  after: string[];
}

/** Old and new side by side, in plain words. */
export function changeLines(
  changes: readonly DetailChange[],
  liveServiceNames: ReadonlyMap<string, string>,
): ChangeLines[] {
  const names = new Map(liveServiceNames);
  for (const c of changes) if (c.kind === "service" && !names.has(c.id)) names.set(c.id, c.subject);
  return changes.map((c) => {
    const diff = describeChange(c.kind, c.before, c.after, names);
    // Something new: leave out the boxes they didn't fill in.
    if (c.before === null) diff.after = diff.after.filter((l) => !l.endsWith(": —"));
    const label = DETAIL_LABELS[c.kind];
    return {
      key: `${c.kind}:${c.id}`,
      title: `${c.subject}: ${c.before === null && c.kind !== "hours" ? `new ${label}` : label}`,
      // Unticking the last service leaves nothing to compare on one side.
      before: diff.before.length ? diff.before : ["—"],
      after: diff.after.length ? diff.after : ["—"],
    };
  });
}

export interface ClientTicket {
  id: string;
  number: number;
  title: string;
  group: ClientGroup;
  cancelled: boolean;
  createdAt: string;
  wantedBy: string | null;
  estimate: string | null;
  duringOnboarding: boolean;
  canCancel: boolean;
  canReorder: boolean;
}

/**
 * The only shape of a request that is sent to a client. Size, clocks, start and
 * finish times, and internal notes are left out on purpose.
 */
export function clientTicket(t: TicketRow): ClientTicket {
  return {
    id: t.id,
    number: t.number,
    title: t.title,
    group: clientGroup(t.status),
    cancelled: t.status === "cancelled",
    createdAt: t.created_at,
    wantedBy: t.wanted_by,
    estimate:
      isOpenTicket(t.status) && t.status !== "submitted" ? estimateText(t.estimate_days) : null,
    duringOnboarding: t.during_onboarding,
    canCancel: canMove(t.status, "cancelled", "client", t.kind),
    canReorder: (t.status === "submitted" || t.status === "queued") && !t.started,
  };
}

export type ThreadItem =
  | { type: "message"; key: string; who: "you" | "team" | "dabr"; body: string; at: string }
  | { type: "notice"; key: string; body: string; at: string };

export function clientThread(
  messages: MessageRow[],
  events: EventRow[],
  userId: string,
): ThreadItem[] {
  const items: ThreadItem[] = messages.map((m) => ({
    type: "message",
    key: `m${m.id}`,
    who: m.from_staff ? "dabr" : m.author_id === userId ? "you" : "team",
    body: m.from_staff ? clientText(m.body) : m.body,
    at: m.created_at,
  }));
  for (const e of events) {
    if (e.type === "estimate")
      items.push({
        type: "notice",
        key: `e${e.id}`,
        body: `DABR updated the time estimate: ${estimateText(Number(e.to_value)).toLowerCase()}`,
        at: e.created_at,
      });
    if (e.type === "reverted")
      items.push({
        type: "notice",
        key: `e${e.id}`,
        body: "DABR put the previous details back",
        at: e.created_at,
      });
  }
  return items.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
