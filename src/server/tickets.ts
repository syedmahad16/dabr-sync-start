import { z } from "zod";
import { getServiceSupabase, NOT_AVAILABLE_MESSAGE } from "@/server/db";
import {
  getBusinessDetails,
  type Actor,
  type LocationRecord,
  type ServiceRecord,
} from "@/server/business-details";
import {
  DETAIL_SCHEMAS,
  describeDetail,
  DETAIL_LABELS,
  type DetailKind,
} from "@/lib/business-details";
import {
  workedMs,
  workdayMs,
  workingMs,
  workingTimeText,
  type StatusChange,
  type WorkSettings,
} from "@/lib/business-time";
import { looksLikeSecret } from "@/lib/secret-check";
import {
  changeLines,
  clientThread,
  clientTicket,
  type ChangeLines,
  type DetailChange,
  type EventRow,
  type MessageRow,
  type TicketRow,
} from "@/lib/ticket-view";
import {
  canMove,
  isOpenTicket,
  REQUEST_SECRET_WARNING,
  TICKET_SIZES,
  TICKET_STATUSES,
  type TicketKind,
  type TicketSize,
  type TicketStatus,
} from "@/lib/tickets";
import { isStuck, latestBy, type EvidenceRow } from "@/lib/types";

const CHANGED = "This request changed while you were looking at it. Here's the latest.";
const DONE_SHOWN = 30;
type Saved = { error: string | null };
const OK: Saved = { error: null };

const secretIn = (...texts: string[]) => texts.some((t) => looksLikeSecret(t));

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await getServiceSupabase().rpc(name, args);
  if (error) throw error;
  return data as T;
}

async function loadTicket(ticketId: string): Promise<TicketRow> {
  const { data, error } = await getServiceSupabase()
    .from("tickets")
    .select("*")
    .eq("id", z.string().uuid().parse(ticketId))
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error(NOT_AVAILABLE_MESSAGE);
  return data as TicketRow;
}

async function loadThread(ticketId: string) {
  const supabase = getServiceSupabase();
  const [messages, events] = await Promise.all([
    supabase.from("ticket_messages").select("*").eq("ticket_id", ticketId).order("id"),
    supabase.from("ticket_events").select("*").eq("ticket_id", ticketId).order("id"),
  ]);
  if (messages.error) throw messages.error;
  if (events.error) throw events.error;
  return { messages: messages.data as MessageRow[], events: events.data as EventRow[] };
}

async function serviceNames(clientId: string): Promise<Map<string, string>> {
  const { data, error } = await getServiceSupabase()
    .from("services")
    .select("id, name")
    .eq("client_id", clientId);
  if (error) throw error;
  return new Map((data ?? []).map((s) => [String(s.id), String(s.name)]));
}

// Clients ---------------------------------------------------------------------
// The caller has already checked that this person belongs to the client.

export async function listClientTicketsFn(input: { data: { clientId: string } }) {
  const base = () =>
    getServiceSupabase().from("tickets").select("*").eq("client_id", input.data.clientId);
  const [open, closed] = await Promise.all([
    base().not("status", "in", "(done,cancelled)").order("queue_position"),
    base()
      .in("status", ["done", "cancelled"])
      .order("closed_at", { ascending: false })
      .limit(DONE_SHOWN),
  ]);
  if (open.error) throw open.error;
  if (closed.error) throw closed.error;
  return [...open.data, ...closed.data].map((t) => clientTicket(t as TicketRow));
}

export async function getClientTicketFn(input: { data: { ticketId: string }; userId: string }) {
  const t = await loadTicket(input.data.ticketId);
  const [{ messages, events }, names] = await Promise.all([
    loadThread(t.id),
    serviceNames(t.client_id),
  ]);
  return {
    ...clientTicket(t),
    details: t.details,
    links: t.links,
    changes: changeLines(t.changes, names),
    thread: clientThread(messages, events, input.userId),
  };
}
export type ClientTicketDetail = Awaited<ReturnType<typeof getClientTicketFn>>;

const link = z
  .string()
  .trim()
  .max(1000)
  .transform((s) => (/^https?:\/\//i.test(s) ? s : `https://${s}`))
  .refine((s) => {
    try {
      return new URL(s).hostname.includes(".");
    } catch {
      return false;
    }
  }, "One of the links doesn't look right.");

const requestSchema = z.object({
  clientId: z.string().uuid(),
  title: z
    .string()
    .trim()
    .min(1, "Tell us what you need.")
    .max(160, "Please keep the first line shorter."),
  details: z.string().trim().max(5000).default(""),
  links: z.array(link).max(10, "Please send up to 10 links.").default([]),
  wantedBy: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .default(null),
});
export type NewRequestInput = z.input<typeof requestSchema>;

/** True until every onboarding this client has is live. */
async function isOnboarding(clientId: string): Promise<boolean> {
  const { data, error } = await getServiceSupabase()
    .from("projects")
    .select("id")
    .eq("client_id", clientId)
    .is("archived_at", null)
    .neq("status", "live")
    .limit(1);
  if (error) throw error;
  return data.length > 0;
}

async function create(
  t: {
    clientId: string;
    kind: TicketKind;
    title: string;
    details: string;
    links: string[];
    wantedBy: string | null;
    changes: DetailChange[];
  },
  actor: Actor,
) {
  return rpc<{ status: "saved"; id: string; number: number } | { status: "already_requested" }>(
    "ticket_create",
    {
      p_client: t.clientId,
      p_kind: t.kind,
      p_title: t.title,
      p_details: t.details,
      p_links: t.links,
      p_wanted_by: t.wantedBy,
      p_changes: t.changes,
      p_during_onboarding: await isOnboarding(t.clientId),
      p_actor_id: actor.id,
      p_actor_name: actor.name,
    },
  );
}

export async function createRequestFn(input: {
  data: NewRequestInput;
  actor: Actor;
}): Promise<{ error: string | null; id: string | null }> {
  const parsed = requestSchema.safeParse(input.data);
  if (!parsed.success) return { error: parsed.error.issues[0].message, id: null };
  const d = parsed.data;
  if (secretIn(d.title, d.details, `${d.title}\n${d.details}`, ...d.links))
    return { error: REQUEST_SECRET_WARNING, id: null };
  const res = await create({ ...d, kind: "request", changes: [] }, input.actor);
  return { error: null, id: res.status === "saved" ? res.id : null };
}

/** The text of a value, with keys in a fixed order, so equal values match. */
function canonical(v: unknown): string {
  return JSON.stringify(v, (_, x: unknown) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)))
      : x,
  );
}

const EDITABLE = ["location", "hours", "service", "location_services"] as const;
const detailChangeSchema = z.object({
  clientId: z.string().uuid(),
  note: z.string().trim().max(2000).default(""),
  edits: z
    .array(
      z.object({
        kind: z.enum(EDITABLE),
        id: z.string().uuid(),
        value: z.unknown(),
        /** What the person was looking at, as JSON text; "null" when it's new. */
        expected: z.string().max(100_000),
      }),
    )
    .min(1)
    .max(100),
});
export type DetailChangeInput = {
  clientId: string;
  note?: string;
  edits: Array<{ kind: (typeof EDITABLE)[number]; id: string; value: {} | null; expected: string }>;
};

function liveValue(
  kind: DetailKind,
  id: string,
  live: { locations: LocationRecord[]; services: ServiceRecord[] },
): unknown {
  if (kind === "service") {
    const s = live.services.find((x) => x.id === id);
    if (!s) return null;
    const { id: _, ...value } = s;
    return value;
  }
  const l = live.locations.find((x) => x.id === id);
  if (kind === "hours") return l?.hours ?? null;
  if (kind === "location_services") return l?.serviceIds ?? [];
  if (!l) return null;
  const { id: _, hours: _h, serviceIds: _s, ...value } = l;
  return value;
}

/** Turns edits made together into one request. The live details stay as they are. */
export async function requestDetailChangeFn(input: {
  data: DetailChangeInput;
  actor: Actor;
}): Promise<{ error: string | null; id: string | null }> {
  const fail = (error: string) => ({ error, id: null });
  const data = detailChangeSchema.parse(input.data);
  if (secretIn(data.note)) return fail(REQUEST_SECRET_WARNING);
  const live = await getBusinessDetails(data.clientId);

  const parsed: Array<Omit<DetailChange, "subject">> = [];
  for (const e of data.edits) {
    const value = DETAIL_SCHEMAS[e.kind].safeParse(e.value);
    if (!value.success) return fail(value.error.issues[0].message);
    const before = liveValue(e.kind, e.id, live);
    if (canonical(before) === canonical(value.data)) continue;
    if (canonical(before) !== canonical(JSON.parse(e.expected)))
      return fail(
        "Some of these details were updated while you were editing. Reload the page to see the latest, then try again.",
      );
    parsed.push({ kind: e.kind, id: e.id, before, after: value.data });
  }
  if (parsed.length === 0) return fail("Nothing is different from what we have now.");

  const names = new Map<string, string>(
    [...live.locations, ...live.services].map((x) => [x.id, x.name]),
  );
  for (const c of parsed)
    if (c.kind === "location" || c.kind === "service") {
      if (!names.has(c.id)) names.set(c.id, (c.after as { name: string }).name);
    }
  const known = (ids: string[]) => ids.every((id) => names.has(id));
  const changes: DetailChange[] = [];
  for (const c of parsed) {
    if (!known([c.id]) || (c.kind === "location_services" && !known(c.after as string[])))
      return fail("Something here no longer exists. Reload the page and try again.");
    changes.push({ ...c, subject: names.get(c.id)! });
  }
  const texts = changes.flatMap((c) => describeDetail(c.kind, c.after, names));
  // Phone numbers and prices are expected here, so only words are checked.
  if (texts.some((t) => !t.startsWith("Phone: ") && looksLikeSecret(t)))
    return fail(REQUEST_SECRET_WARNING);

  const first = changes[0];
  const title =
    changes.length === 1
      ? `Change ${DETAIL_LABELS[first.kind]}: ${first.subject}`.slice(0, 160)
      : `${changes.length} changes to business details`;
  const res = await create(
    {
      clientId: data.clientId,
      kind: "detail_change",
      title,
      details: data.note,
      links: [],
      wantedBy: null,
      changes,
    },
    input.actor,
  );
  if (res.status !== "saved")
    return fail("A change to one of these is already on its way. Reload the page to see it.");
  return { error: null, id: res.id };
}

/** Business details for the client's own page, and what is already requested. */
export async function getClientDetailsFn(input: { data: { clientId: string } }) {
  const { clientId } = input.data;
  const supabase = getServiceSupabase();
  const [client, details, open] = await Promise.all([
    supabase.from("clients").select("id, name, timezone").eq("id", clientId).single(),
    getBusinessDetails(clientId),
    supabase
      .from("tickets")
      .select("id, changes")
      .eq("client_id", clientId)
      .eq("kind", "detail_change")
      .not("status", "in", "(done,cancelled)"),
  ]);
  if (client.error) throw client.error;
  if (open.error) throw open.error;
  return {
    client: {
      id: String(client.data.id),
      name: String(client.data.name),
      timezone: String(client.data.timezone),
    },
    locations: details.locations,
    services: details.services,
    settings: details.settings,
    requested: open.data.flatMap((t) =>
      (t.changes as DetailChange[]).map((c) => ({
        key: `${c.kind}:${c.id}`,
        ticketId: String(t.id),
        /** Set when it's something new, which isn't in the live lists yet. */
        newName:
          c.before === null && (c.kind === "location" || c.kind === "service") ? c.subject : null,
        kind: c.kind,
      })),
    ),
  };
}

const orderSchema = z.object({ order: z.array(z.string().uuid()).max(500) });
export async function reorderTicketsFn(input: {
  data: { clientId: string; order: string[] };
  actor: Actor;
}): Promise<Saved> {
  const { order } = orderSchema.parse(input.data);
  const res = await rpc<{ status: string }>("tickets_reorder", {
    p_client: input.data.clientId,
    p_order: order,
    p_actor_id: input.actor.id,
    p_actor_name: input.actor.name,
  });
  return res.status === "saved"
    ? OK
    : { error: "The list changed in the meantime. Here's the latest." };
}

const bodySchema = z
  .string()
  .trim()
  .min(1, "Write a message first.")
  .max(5000, "Please keep it under 5,000 characters.");

export async function clientReplyFn(input: {
  data: { ticketId: string; body: string };
  actor: Actor;
}): Promise<Saved> {
  const body = bodySchema.safeParse(input.data.body);
  if (!body.success) return { error: body.error.issues[0].message };
  if (secretIn(body.data)) return { error: REQUEST_SECRET_WARNING };
  const t = await loadTicket(input.data.ticketId);
  if (t.status === "cancelled")
    return { error: "This request was cancelled. Please send a new one." };
  await rpc("ticket_reply", {
    p_ticket: t.id,
    p_body: body.data,
    p_staff: false,
    p_actor_id: input.actor.id,
    p_actor_name: input.actor.name,
  });
  return OK;
}

async function move(
  t: TicketRow,
  to: TicketStatus,
  who: "staff" | "client",
  actor: Actor,
): Promise<Saved> {
  if (!canMove(t.status, to, who, t.kind))
    return { error: "That isn't possible for this request right now." };
  const res = await rpc<{ status: string }>("ticket_move", {
    p_ticket: t.id,
    p_from: t.status,
    p_to: to,
    p_staff: who === "staff",
    p_actor_id: actor.id,
    p_actor_name: actor.name,
  });
  return res.status === "saved" ? OK : { error: CHANGED };
}

export async function cancelRequestFn(input: {
  data: { ticketId: string };
  actor: Actor;
}): Promise<Saved> {
  return move(await loadTicket(input.data.ticketId), "cancelled", "client", input.actor);
}

// Staff -------------------------------------------------------------------------

export async function getWorkSettings(): Promise<WorkSettings> {
  const { data, error } = await getServiceSupabase()
    .from("work_settings")
    .select("timezone, day_start, day_end, holidays")
    .single();
  if (error) throw error;
  return {
    timezone: String(data.timezone),
    dayStart: String(data.day_start),
    dayEnd: String(data.day_end),
    holidays: data.holidays as string[],
  };
}

const workSettingsSchema = z
  .object({
    timezone: z
      .string()
      .refine((tz) => Intl.supportedValuesOf("timeZone").includes(tz), "Choose a time zone."),
    dayStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 09:00."),
    dayEnd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 17:00."),
    holidays: z
      .array(
        z
          .string()
          .regex(
            /^(\d{4}-)?(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/,
            "Write holidays as 12-25 or 2027-11-25.",
          ),
      )
      .max(200),
  })
  .refine((s) => s.dayStart < s.dayEnd, "The day has to end after it starts.");

export async function saveWorkSettingsFn(input: { data: WorkSettings }): Promise<Saved> {
  const parsed = workSettingsSchema.safeParse(input.data);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const s = parsed.data;
  const { error } = await getServiceSupabase()
    .from("work_settings")
    .update({
      timezone: s.timezone,
      day_start: s.dayStart,
      day_end: s.dayEnd,
      holidays: Array.from(new Set(s.holidays)).sort(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", true);
  if (error) throw error;
  return OK;
}

export async function setSlotsFn(input: {
  data: { clientId: string; slots: number };
}): Promise<Saved> {
  const d = z
    .object({ clientId: z.string().uuid(), slots: z.number().int().min(1).max(20) })
    .parse(input.data);
  await rpc("client_set_slots", { p_client: d.clientId, p_slots: d.slots });
  return OK;
}

/** Staff-only times. Nothing here may be sent to a client. */
function clocks(t: TicketRow, changes: StatusChange[], s: WorkSettings, now = Date.now()) {
  const worked = workedMs(changes, now, s);
  const left = t.estimate_days * workdayMs(s) - worked;
  const response = workingMs(
    Date.parse(t.created_at),
    t.first_response_at ? Date.parse(t.first_response_at) : now,
    s,
  );
  return {
    worked: workingTimeText(worked, s),
    left: workingTimeText(Math.abs(left), s),
    leftMs: left,
    overdue: left < 0,
    firstResponse: workingTimeText(response, s),
    responded: t.first_response_at !== null,
  };
}

function staffTicket(t: TicketRow, clientName: string, changes: StatusChange[], s: WorkSettings) {
  return {
    id: t.id,
    clientId: t.client_id,
    clientName,
    number: t.number,
    title: t.title,
    kind: t.kind,
    size: t.size,
    status: t.status,
    estimateDays: t.estimate_days,
    wantedBy: t.wanted_by,
    duringOnboarding: t.during_onboarding,
    createdAt: t.created_at,
    needsReply:
      t.status !== "cancelled" &&
      t.last_client_message_at !== null &&
      (t.last_staff_message_at === null || t.last_client_message_at > t.last_staff_message_at),
    clock: clocks(t, changes, s),
  };
}
export type StaffTicket = ReturnType<typeof staffTicket>;

/** Steps where the client pressed "I can't do this yet". Read live from onboarding, never copied. */
async function stuckSteps() {
  const { data, error } = await getServiceSupabase()
    .from("requirements")
    .select(
      "id, title, project_id, projects!inner(name, archived_at, client_id, clients(name)), evidence(requirement_id, payload, created_at)",
    )
    .eq("status", "submitted")
    .eq("owner", "client")
    .is("projects.archived_at", null)
    .eq("evidence.payload->>stuck", "true");
  if (error) throw error;
  const candidates = (data ?? []).filter((r) => r.evidence.length > 0);
  if (candidates.length === 0) return [];
  // Only if the newest answer is still the call for help.
  const all = await getServiceSupabase()
    .from("evidence")
    .select("*")
    .in(
      "requirement_id",
      candidates.map((r) => r.id),
    );
  if (all.error) throw all.error;
  const latest = latestBy(all.data as EvidenceRow[]);
  return candidates
    .filter((r) => isStuck(latest.get(r.id)))
    .map((r) => {
      const project = r.projects as unknown as {
        name: string;
        client_id: string | null;
        clients: { name: string } | null;
      };
      const evidence = latest.get(r.id)!;
      return {
        requirementId: String(r.id),
        projectId: String(r.project_id),
        clientId: project.client_id,
        clientName: project.clients?.name ?? project.name,
        title: String(r.title),
        note: evidence.payload?.value ?? "",
        at: evidence.created_at,
      };
    })
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
export type StuckStep = Awaited<ReturnType<typeof stuckSteps>>[number];

export async function getTicketBoardFn() {
  const supabase = getServiceSupabase();
  const [open, closed, settings, stuck, clients] = await Promise.all([
    supabase
      .from("tickets")
      .select("*")
      .not("status", "in", "(done,cancelled)")
      .order("queue_position")
      .limit(1000),
    supabase
      .from("tickets")
      .select("*")
      .eq("status", "done")
      .order("updated_at", { ascending: false })
      .limit(50),
    getWorkSettings(),
    stuckSteps(),
    supabase.from("clients").select("id, name").order("name"),
  ]);
  for (const r of [open, closed, clients]) if (r.error) throw r.error;
  const tickets = [...(open.data ?? []), ...(closed.data ?? [])] as TicketRow[];

  // In batches: a long list of ids doesn't fit in one web address.
  const changes = new Map<string, StatusChange[]>();
  const ids = tickets.map((t) => t.id);
  const batches = Array.from({ length: Math.ceil(ids.length / 50) }, (_, i) =>
    ids.slice(i * 50, i * 50 + 50),
  );
  const events = await Promise.all(
    batches.map((b) =>
      supabase
        .from("ticket_events")
        .select("ticket_id, to_value, created_at")
        .eq("type", "status")
        .in("ticket_id", b)
        .order("id"),
    ),
  );
  for (const r of events) {
    if (r.error) throw r.error;
    for (const e of r.data) {
      const list = changes.get(String(e.ticket_id)) ?? [];
      list.push({ to: String(e.to_value), at: String(e.created_at) });
      changes.set(String(e.ticket_id), list);
    }
  }
  const names = new Map((clients.data ?? []).map((c) => [String(c.id), String(c.name)]));
  return {
    tickets: tickets.map((t) =>
      staffTicket(t, names.get(t.client_id) ?? "", changes.get(t.id) ?? [], settings),
    ),
    stuck,
    clients: Array.from(names, ([id, name]) => ({ id, name })),
    settings,
  };
}

export async function getStaffTicketFn(input: { data: { ticketId: string } }) {
  const t = await loadTicket(input.data.ticketId);
  const supabase = getServiceSupabase();
  const [{ messages, events }, names, settings, client, notes, versions] = await Promise.all([
    loadThread(t.id),
    serviceNames(t.client_id),
    getWorkSettings(),
    supabase.from("clients").select("name").eq("id", t.client_id).single(),
    supabase
      .from("ticket_notes")
      .select("id, author_name, body, created_at")
      .eq("ticket_id", t.id)
      .order("id"),
    supabase.from("record_versions").select("id, reverts").eq("ticket_id", t.id),
  ]);
  for (const r of [client, notes, versions]) if (r.error) throw r.error;
  const status = events
    .filter((e) => e.type === "status")
    .map((e) => ({ to: e.to_value ?? "", at: e.created_at }));
  const undone = new Set((versions.data ?? []).map((v) => v.reverts));
  return {
    ...staffTicket(t, String(client.data!.name), status, settings),
    details: t.details,
    links: t.links,
    createdBy: t.created_by_name,
    changes: changeLines(t.changes, names),
    canRevert: (versions.data ?? []).some((v) => v.reverts === null && !undone.has(v.id)),
    messages: messages.map((m) => ({
      id: m.id,
      fromStaff: m.from_staff,
      author: m.author_name,
      body: m.body,
      at: m.created_at,
    })),
    notes: (notes.data ?? []).map((n) => ({
      id: Number(n.id),
      author: String(n.author_name),
      body: String(n.body),
      at: String(n.created_at),
    })),
    events: events.map((e) => ({
      id: e.id,
      type: e.type,
      from: e.from_value,
      to: e.to_value,
      actor: e.actor_name,
      at: e.created_at,
    })),
  };
}
export type StaffTicketDetail = Awaited<ReturnType<typeof getStaffTicketFn>>;

const ticketId = z.string().uuid();

export async function staffReplyFn(input: {
  data: { ticketId: string; body: string; wait: boolean };
  actor: Actor;
}): Promise<Saved> {
  const body = bodySchema.safeParse(input.data.body);
  if (!body.success) return { error: body.error.issues[0].message };
  if (secretIn(body.data)) return { error: REQUEST_SECRET_WARNING };
  const t = await loadTicket(input.data.ticketId);
  if (input.data.wait && !canMove(t.status, "waiting_on_client", "staff", t.kind))
    return { error: "That isn't possible for this request right now." };
  await rpc("ticket_reply", {
    p_ticket: t.id,
    p_body: body.data,
    p_staff: true,
    p_actor_id: input.actor.id,
    p_actor_name: input.actor.name,
  });
  return input.data.wait ? move(t, "waiting_on_client", "staff", input.actor) : OK;
}

export async function addNoteFn(input: {
  data: { ticketId: string; body: string };
  actor: Actor;
}): Promise<Saved> {
  const body = bodySchema.safeParse(input.data.body);
  if (!body.success) return { error: body.error.issues[0].message };
  if (secretIn(body.data)) return { error: REQUEST_SECRET_WARNING };
  const { error } = await getServiceSupabase()
    .from("ticket_notes")
    .insert({
      ticket_id: ticketId.parse(input.data.ticketId),
      author_id: input.actor.id,
      author_name: input.actor.name,
      body: body.data,
    });
  if (error) throw error;
  return OK;
}

const planSchema = z.object({
  ticketId,
  size: z.enum(TICKET_SIZES),
  estimateDays: z.number().int().min(1).max(60),
});
export type TicketPlanInput = z.infer<typeof planSchema> & { accept?: boolean };

/** Sets size and estimate; with accept, also puts a new request in the queue. */
export async function planTicketFn(input: { data: TicketPlanInput; actor: Actor }): Promise<Saved> {
  const d = planSchema.parse(input.data);
  const t = await loadTicket(d.ticketId);
  if (!isOpenTicket(t.status)) return { error: "This request is closed." };
  await rpc("ticket_plan", {
    p_ticket: t.id,
    p_size: d.size satisfies TicketSize,
    p_estimate_days: d.estimateDays,
    p_actor_id: input.actor.id,
    p_actor_name: input.actor.name,
  });
  return input.data.accept ? move(t, "queued", "staff", input.actor) : OK;
}

export type FinishResult = Saved & { conflicts: Array<{ title: string; current: string[] }> };
type ChangeRpc = {
  status: string;
  conflicts?: Array<{ kind: DetailKind; id: string; current: unknown }>;
};

async function changeResult(res: ChangeRpc, t: TicketRow): Promise<FinishResult> {
  if (res.status === "conflict") {
    const names = await serviceNames(t.client_id);
    return {
      error: null,
      conflicts: (res.conflicts ?? []).map((c) => ({
        title: `${t.changes.find((x) => x.kind === c.kind && x.id === c.id)?.subject ?? ""}: ${DETAIL_LABELS[c.kind]}`,
        current: describeDetail(c.kind, c.current, names),
      })),
    };
  }
  return { error: res.status === "changed" ? CHANGED : null, conflicts: [] };
}

const moveSchema = z.object({
  ticketId,
  to: z.enum(TICKET_STATUSES),
  /** For detail changes: "I made this change in the client's system". */
  confirmed: z.boolean().default(false),
  force: z.boolean().default(false),
});
export type MoveTicketInput = z.input<typeof moveSchema>;

export async function moveTicketFn(input: {
  data: MoveTicketInput;
  actor: Actor;
}): Promise<FinishResult> {
  const d = moveSchema.parse(input.data);
  const t = await loadTicket(d.ticketId);
  if (d.to === "waiting_on_client")
    return { error: "Send a message saying what you need from them.", conflicts: [] };
  if (t.kind !== "detail_change" || d.to !== "done")
    return { ...(await move(t, d.to, "staff", input.actor)), conflicts: [] };

  if (!canMove(t.status, "done", "staff", t.kind))
    return { error: "That isn't possible for this request right now.", conflicts: [] };
  if (!d.confirmed)
    return { error: "First tick that you made this change in the client's system.", conflicts: [] };
  const res = await rpc<ChangeRpc>("ticket_finish_change", {
    p_ticket: t.id,
    p_from: t.status,
    p_actor_id: input.actor.id,
    p_actor_name: input.actor.name,
    p_force: d.force,
  });
  return changeResult(res, t);
}

export async function revertTicketFn(input: {
  data: { ticketId: string; force?: boolean };
  actor: Actor;
}): Promise<FinishResult> {
  const t = await loadTicket(input.data.ticketId);
  const res = await rpc<ChangeRpc>("ticket_revert_change", {
    p_ticket: t.id,
    p_actor_id: input.actor.id,
    p_actor_name: input.actor.name,
    p_force: input.data.force ?? false,
  });
  return changeResult(res, t);
}
export type { ChangeLines };
