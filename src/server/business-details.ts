import { getServiceSupabase } from "@/server/db";
import {
  hoursToText,
  planDetails,
  planIsEmpty,
  sharesDetails,
  timezoneToText,
  typedDetails,
  type DetailPlan,
  type TypedDetails,
} from "@/lib/shared-details";
import { isStuck, type EvidenceRow } from "@/lib/types";
import { z } from "zod";
import {
  DETAIL_SCHEMAS,
  type DetailInput,
  type DetailKind,
  type DetailValue,
  type ClientSettings,
  type Hours,
  type LocationDetails,
  type ServiceDetails,
} from "@/lib/business-details";

export interface Actor {
  id: string | null;
  name: string;
}

export type ChangeResult =
  | { status: "saved"; version: number }
  | { status: "unchanged" }
  /** Someone changed it in the meantime. Nothing was saved. */
  | { status: "conflict"; current: unknown; restores?: unknown };

/**
 * The only way to change a client's business details. The database saves the
 * new value and its history entry together, and the app can't write to these
 * tables any other way.
 *
 * id: the location for "location", "hours" and "location_services", the service
 * for "service", the client for "settings". Use crypto.randomUUID() for new ones.
 * expected: the value the person was looking at (null if there was none). When
 * given and it no longer matches, nothing is saved and you get "conflict".
 */
export async function applyChange<K extends DetailKind>(change: {
  clientId: string;
  kind: K;
  id: string;
  value: DetailInput<K>;
  actor: Actor;
  ticketId?: string;
  expected?: DetailValue<K> | null;
}): Promise<ChangeResult> {
  const parsed = DETAIL_SCHEMAS[change.kind].safeParse(change.value);
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);
  const { data, error } = await getServiceSupabase().rpc("apply_change", {
    p_client: change.clientId,
    p_entity: change.kind,
    p_id: change.id,
    p_after: parsed.data,
    p_actor_id: change.actor.id,
    p_actor_name: change.actor.name,
    p_ticket: change.ticketId ?? null,
    p_check: change.expected !== undefined,
    p_expected: change.expected ?? null,
  });
  if (error) throw error;
  return data as ChangeResult;
}

/**
 * Restores the value from before one change, as a new history entry. If it was
 * changed again since, returns "conflict" with both values; show them to staff,
 * then call again with force to go ahead.
 */
export async function revertChange(input: {
  versionId: number;
  actor: Actor;
  force?: boolean;
  ticketId?: string;
}): Promise<ChangeResult> {
  const { data, error } = await getServiceSupabase().rpc("revert_change", {
    p_version: input.versionId,
    p_actor_id: input.actor.id,
    p_actor_name: input.actor.name,
    p_force: input.force ?? false,
    p_ticket: input.ticketId ?? null,
  });
  if (error) throw error;
  return data as ChangeResult;
}

export interface LocationRecord extends LocationDetails {
  id: string;
  hours: Hours | null;
  serviceIds: string[];
}
export interface ServiceRecord extends ServiceDetails {
  id: string;
}

/** The live business details, in the exact shapes applyChange() compares with. */
export async function getBusinessDetails(clientId: string): Promise<{
  locations: LocationRecord[];
  services: ServiceRecord[];
  settings: ClientSettings | null;
}> {
  const supabase = getServiceSupabase();
  const [locations, services, settings] = await Promise.all([
    supabase
      .from("locations")
      .select(
        "id, name, address, phone, timezone, active, location_hours(weekly, closures), location_services(service_id)",
      )
      .eq("client_id", clientId)
      .order("created_at"),
    supabase
      .from("services")
      .select("id, name, description, price_note, anything_else, active")
      .eq("client_id", clientId)
      .order("name"),
    supabase
      .from("client_settings")
      .select("voice, languages, logo_url")
      .eq("client_id", clientId)
      .maybeSingle(),
  ]);
  if (settings.error) throw settings.error;
  if (locations.error) throw locations.error;
  if (services.error) throw services.error;
  return {
    locations: (locations.data ?? []).map(({ location_hours, location_services, ...l }) => ({
      ...(l as LocationDetails & { id: string }),
      // The API returns a list here, though a location has at most one.
      hours: ([location_hours].flat()[0] as Hours | undefined) ?? null,
      serviceIds: location_services.map((s) => String(s.service_id)).sort(),
    })),
    services: (services.data ?? []) as ServiceRecord[],
    settings: settings.data as ClientSettings | null,
  };
}

export type ActivityItem =
  | {
      type: "event";
      key: string;
      at: string;
      actor: string;
      event: string;
      project: string;
      title: string | null;
      reason: string | null;
    }
  | {
      type: "change";
      key: string;
      at: string;
      actor: string;
      versionId: number;
      kind: DetailKind;
      subject: string;
      /** JSON text: the shape depends on what was changed. */
      before: string;
      after: string;
      isUndo: boolean;
    };

const ACTIVITY_LIMIT = 100;

/** Everything on the staff page for one client. */
export async function getClientRecordFn(input: { data: { clientId: string } }) {
  const { clientId } = z.object({ clientId: z.string().uuid() }).parse(input.data);
  const supabase = getServiceSupabase();
  const [client, projects, versions, details] = await Promise.all([
    supabase
      .from("clients")
      .select("id, name, status, timezone, payment_url, active_slots, reminders_paused")
      .eq("id", clientId)
      .maybeSingle(),
    supabase
      .from("projects")
      .select("id, name, archived_at, created_at, requirements(id, gate, blocks, status, owner)")
      .eq("client_id", clientId)
      .order("created_at", { ascending: false }),
    supabase
      .from("record_versions")
      .select("id, entity, entity_id, before, after, actor_name, reverts, created_at")
      .eq("client_id", clientId)
      .order("id", { ascending: false })
      .limit(ACTIVITY_LIMIT),
    getBusinessDetails(clientId),
  ]);
  for (const r of [client, projects, versions]) if (r.error) throw r.error;
  if (!client.data) return null;

  const projectNames = new Map((projects.data ?? []).map((p) => [String(p.id), String(p.name)]));
  const events = await supabase
    .from("events")
    .select("id, project_id, actor, event_type, payload, created_at")
    .in("project_id", [...projectNames.keys()])
    .order("created_at", { ascending: false })
    .limit(ACTIVITY_LIMIT);
  if (events.error) throw events.error;

  const names = new Map<string, string>([
    ...details.locations.map((l) => [l.id, l.name] as const),
    ...details.services.map((s) => [s.id, s.name] as const),
  ]);
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  const activity: ActivityItem[] = [
    ...(events.data ?? []).map((e): ActivityItem => {
      const payload = (e.payload ?? {}) as Record<string, unknown>;
      return {
        type: "event",
        key: `e${e.id}`,
        at: String(e.created_at),
        actor: String(e.actor),
        event: String(e.event_type),
        project: projectNames.get(String(e.project_id)) ?? "",
        title: str(payload.title),
        reason: str(payload.reason),
      };
    }),
    ...(versions.data ?? []).map((v): ActivityItem => ({
      type: "change",
      key: `v${v.id}`,
      at: String(v.created_at),
      actor: String(v.actor_name),
      versionId: Number(v.id),
      kind: v.entity as DetailKind,
      subject: names.get(String(v.entity_id)) ?? "",
      before: JSON.stringify(v.before ?? null),
      after: JSON.stringify(v.after ?? null),
      isUndo: v.reverts !== null,
    })),
  ]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, ACTIVITY_LIMIT);

  return {
    client: {
      id: String(client.data.id),
      name: String(client.data.name),
      timezone: String(client.data.timezone),
      paymentUrl: (client.data.payment_url as string | null) ?? "",
      activeSlots: Number(client.data.active_slots),
      remindersPaused: Boolean(client.data.reminders_paused),
    },
    projects: (projects.data ?? []).map((p) => ({
      id: String(p.id),
      name: String(p.name),
      archived: Boolean(p.archived_at),
      requirements: p.requirements.map((r) => ({
        id: String(r.id),
        gate: String(r.gate),
        blocks: r.blocks as string | null,
        status: String(r.status),
        owner: String(r.owner),
      })),
    })),
    ...details,
    activity,
  };
}

export type ClientRecord = NonNullable<Awaited<ReturnType<typeof getClientRecordFn>>>;

const saveSchema = z.object({
  clientId: z.string().uuid(),
  kind: z.enum(["location", "hours", "service", "location_services", "settings"]),
  id: z.string().uuid(),
  value: z.unknown(),
  /** What the person was looking at; null when it's new. */
  expected: z.unknown(),
});
export type SaveDetailInput = {
  [K in DetailKind]: {
    clientId: string;
    kind: K;
    id: string;
    value: DetailInput<K>;
    expected: DetailValue<K> | null;
  };
}[DetailKind];

/** A staff edit. Returns an error to show instead of throwing for bad input. */
export async function saveDetailFn(input: {
  data: SaveDetailInput;
  actor: Actor;
}): Promise<{ error: string | null }> {
  const data = saveSchema.parse(input.data) as SaveDetailInput;
  const parsed = DETAIL_SCHEMAS[data.kind].safeParse(data.value);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const res = await applyChange({ ...data, expected: data.expected ?? null, actor: input.actor });
  return {
    error:
      res.status === "conflict"
        ? "Someone else changed this while you were editing. Close this to see the latest, then try again."
        : null,
  };
}

export async function undoChangeFn(input: {
  data: { versionId: number; force?: boolean };
  actor: Actor;
}): Promise<{ status: ChangeResult["status"]; current: string; restores: string }> {
  const data = z
    .object({ versionId: z.number().int().positive(), force: z.boolean().default(false) })
    .parse(input.data);
  const res = await revertChange({ ...data, actor: input.actor });
  return {
    status: res.status,
    // As text: the shape depends on what was changed.
    current: res.status === "conflict" ? JSON.stringify(res.current ?? null) : "null",
    restores: res.status === "conflict" ? JSON.stringify(res.restores ?? null) : "null",
  };
}

/** The live details in the wording clients use, to pre-fill onboarding steps. */
export async function detailsForPortal(clientId: string | null): Promise<TypedDetails> {
  if (!clientId) return { locations: [], services: [] };
  const { locations, services, settings } = await getBusinessDetails(clientId);
  const names = new Map(services.filter((s) => s.active).map((s) => [s.id, s.name]));
  return {
    locations: locations
      .filter((l) => l.active)
      .map((l) => ({
        name: l.name,
        timezone: timezoneToText(l.timezone),
        hours: l.hours ? hoursToText(l.hours.weekly) : "",
        address: l.address ?? "",
        phone: l.phone ?? "",
        closures: l.hours?.closures,
        services: l.serviceIds.flatMap((id) => names.get(id) ?? []),
      })),
    services: services
      .filter((s) => s.active)
      .map((s) => ({
        name: s.name,
        price: s.price_note ?? "",
        duration: "",
        description: s.description ?? "",
        anything_else: s.anything_else ?? "",
      })),
    ...(settings?.voice ? { voice: settings.voice } : {}),
    ...(settings?.languages.length ? { languages: settings.languages } : {}),
  };
}

export interface StepDetails {
  clientId: string;
  timezone: string;
  plan: DetailPlan;
  locations: LocationRecord[];
  services: ServiceRecord[];
  settings: ClientSettings | null;
}

/**
 * What verifying this step would change in the shared record, for staff to
 * confirm. Null when there is nothing to confirm. Saves nothing itself.
 */
export async function getStepDetailsFn(input: {
  data: { projectId: string; requirementId: string };
}): Promise<StepDetails | null> {
  const data = z
    .object({ projectId: z.string().uuid(), requirementId: z.string().uuid() })
    .parse(input.data);
  const supabase = getServiceSupabase();
  const { data: req, error } = await supabase
    .from("requirements")
    .select("template_key, projects(client_id, clients(timezone))")
    .eq("id", data.requirementId)
    .eq("project_id", data.projectId)
    .maybeSingle();
  if (error) throw error;
  if (!req) throw new Error("Requirement not found.");
  const project = req.projects as unknown as {
    client_id: string | null;
    clients: { timezone: string } | null;
  } | null;
  if (!project?.client_id || !sharesDetails(req.template_key)) return null;

  const [evidence, record] = await Promise.all([
    supabase
      .from("evidence")
      .select("payload")
      .eq("requirement_id", data.requirementId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    getBusinessDetails(project.client_id),
  ]);
  if (evidence.error) throw evidence.error;
  const latest = evidence.data as Pick<EvidenceRow, "payload"> | null;
  if (!latest || isStuck(latest)) return null;

  const plan = planDetails(typedDetails(req.template_key, latest.payload?.fields ?? {}), record);
  if (planIsEmpty(plan)) return null;
  return {
    clientId: project.client_id,
    timezone: project.clients?.timezone ?? "America/New_York",
    plan,
    ...record,
  };
}
