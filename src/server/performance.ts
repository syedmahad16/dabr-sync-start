import { z } from "zod";
import { getServiceSupabase, NOT_AVAILABLE_MESSAGE } from "@/server/db";
import { GhlError, readDays } from "@/server/ghl";
import { getSecret, setSecret } from "@/server/secrets";
import {
  addDays,
  dayIn,
  METRICS,
  summarize,
  type DayValue,
  type Metric,
  type MetricSummary,
} from "@/lib/metrics";

const HISTORY_DAYS = 62; // two periods of 30 days, and a little room
const DAYS_PER_RUN = 10;
const REREAD_DAYS = 7; // appointments and late calls can still change
const HOUR = 3_600_000;
/** Longer than this without an update counts as stopped. */
const STALE_MS = 36 * HOUR;
const tokenName = (connectionId: string) => `ghl_token:${connectionId}`;

interface Connection {
  id: string;
  client_id: string;
  location_id: string | null;
  ghl_location_id: string;
  timezone: string;
  next_day: string;
  last_success_at: string | null;
  last_error: string | null;
  last_error_at: string | null;
}
const COLUMNS =
  "id, client_id, location_id, ghl_location_id, timezone, next_day, last_success_at, last_error, last_error_at";

// Collecting --------------------------------------------------------------------

/** Updates the connections that are due. Two at a time keeps each run short. */
export async function collectMetrics(now = Date.now()): Promise<number> {
  const supabase = getServiceSupabase();
  const due = await supabase
    .from("metric_connections")
    .select(COLUMNS)
    .eq("active", true)
    .lte("next_sync_at", new Date(now).toISOString())
    .order("next_sync_at")
    .limit(2);
  if (due.error) throw due.error;
  let updated = 0;
  for (const c of due.data as Connection[]) {
    // Taken for 15 minutes, so two runs can't read the same one.
    const mine = await supabase
      .from("metric_connections")
      .update({ next_sync_at: new Date(now + HOUR / 4).toISOString() })
      .eq("id", c.id)
      .lte("next_sync_at", new Date(now).toISOString())
      .select("id");
    if (mine.error) throw mine.error;
    if (mine.data.length && (await collectOne(c, now))) updated++;
  }
  return updated;
}

async function collectOne(c: Connection, now: number): Promise<boolean> {
  const supabase = getServiceSupabase();
  const finish = async (values: Record<string, unknown>) => {
    const { error } = await supabase.from("metric_connections").update(values).eq("id", c.id);
    if (error) throw error;
  };
  const yesterday = addDays(dayIn(now, c.timezone), -1);
  const from = c.next_day <= yesterday ? c.next_day : yesterday;
  const last = addDays(from, DAYS_PER_RUN - 1);
  const to = last < yesterday ? last : yesterday;
  try {
    const token = await getSecret(tokenName(c.id));
    if (!token) throw new GhlError("There is no token. Paste one.", false);
    const rows = await readDays(
      { token, locationId: c.ghl_location_id, timezone: c.timezone },
      from,
      to,
    );
    const saved = await supabase.rpc("metrics_replace", {
      p_connection: c.id,
      p_from: from,
      p_to: to,
      p_rows: rows,
    });
    if (saved.error) throw saved.error;
    const caughtUp = to === yesterday;
    await finish({
      next_day: caughtUp ? addDays(yesterday, 1 - REREAD_DAYS) : addDays(to, 1),
      next_sync_at: new Date(caughtUp ? now + 6 * HOUR : now).toISOString(),
      // Only once everything up to yesterday is in.
      ...(caughtUp ? { last_success_at: new Date(now).toISOString() } : {}),
      last_error: null,
      last_error_at: null,
    });
    return true;
  } catch (err) {
    const known = err instanceof GhlError ? err : null;
    console.error("[performance] update failed", known?.message ?? "unexpected error");
    await finish({
      next_sync_at: new Date(now + (known?.temporary ? HOUR / 4 : HOUR)).toISOString(),
      last_error: known?.message ?? "The update failed. It will try again.",
      last_error_at: new Date(now).toISOString(),
    });
    return false;
  }
}

// Reading -------------------------------------------------------------------------

export const PERIODS = [7, 30] as const;
const viewSchema = z.object({
  clientId: z.string().uuid(),
  days: z.union([z.literal(7), z.literal(30)]),
  locationId: z.string().uuid().nullable().default(null),
});
export type PerformanceInput = z.input<typeof viewSchema>;

export interface PerformanceView {
  business: { name: string; logo: string | null };
  locations: Array<{ id: string; name: string }>;
  from: string;
  until: string;
  metrics: MetricSummary[];
  /**
   * none: nothing has arrived yet. stopped: what's here is right but old.
   */
  state: "ok" | "none" | "stopped";
  lastUpdated: string | null;
}

async function loadConnections(clientId: string): Promise<Connection[]> {
  const { data, error } = await getServiceSupabase()
    .from("metric_connections")
    .select(COLUMNS)
    .eq("client_id", clientId)
    .eq("active", true)
    .order("created_at");
  if (error) throw error;
  return data as Connection[];
}

async function loadDays(connectionIds: string[], from: string, to: string): Promise<DayValue[]> {
  const all: DayValue[] = [];
  // The database answers with at most 1,000 rows at a time.
  for (let at = 0; connectionIds.length > 0; at += 1000) {
    const { data, error } = await getServiceSupabase()
      .from("metric_days")
      .select("connection_id, day, metric, value")
      .in("connection_id", connectionIds)
      .gte("day", from)
      .lte("day", to)
      .order("day")
      .order("connection_id")
      .order("metric")
      .range(at, at + 999);
    if (error) throw error;
    all.push(
      ...data.map((r) => ({
        connectionId: String(r.connection_id),
        day: String(r.day),
        metric: r.metric as Metric,
        value: Number(r.value),
      })),
    );
    if (data.length < 1000) break;
  }
  return all;
}

async function buildView(input: PerformanceInput): Promise<PerformanceView> {
  const d = viewSchema.parse(input);
  const supabase = getServiceSupabase();
  const [client, settings, locations, connections] = await Promise.all([
    supabase.from("clients").select("name, timezone").eq("id", d.clientId).single(),
    supabase.from("client_settings").select("logo_url").eq("client_id", d.clientId).maybeSingle(),
    supabase.from("locations").select("id, name").eq("client_id", d.clientId).order("name"),
    loadConnections(d.clientId),
  ]);
  for (const r of [client, settings, locations]) if (r.error) throw r.error;
  const chosen = connections.filter((c) => !d.locationId || c.location_id === d.locationId);
  const ids = chosen.map((c) => c.id);
  const until = addDays(dayIn(Date.now(), String(client.data!.timezone)), -1);
  const rows = await loadDays(ids, addDays(until, 1 - 2 * d.days), until);
  const updates = chosen.map((c) => (c.last_success_at ? Date.parse(c.last_success_at) : 0));
  // As old as the oldest part of what's shown.
  const oldest = updates.length ? Math.min(...updates) : 0;
  const connected = new Set(connections.map((c) => c.location_id));
  return {
    business: {
      name: String(client.data!.name),
      logo: (settings.data?.logo_url as string | null | undefined) ?? null,
    },
    locations: (locations.data ?? [])
      .filter((l) => connected.has(String(l.id)))
      .map((l) => ({ id: String(l.id), name: String(l.name) })),
    from: addDays(until, 1 - d.days),
    until,
    metrics: summarize(rows, ids, until, d.days),
    // Until the first full update is in, part of a period would look like a drop.
    state:
      rows.length === 0 || !oldest ? "none" : Date.now() - oldest > STALE_MS ? "stopped" : "ok",
    lastUpdated: oldest ? new Date(oldest).toISOString() : null,
  };
}

/** For a client's own people, once staff have switched it on. */
export async function getMyPerformanceFn(input: { data: PerformanceInput }) {
  const { data, error } = await getServiceSupabase()
    .from("clients")
    .select("performance_visible")
    .eq("id", input.data.clientId)
    .single();
  if (error) throw error;
  if (!data.performance_visible)
    throw new Error(NOT_AVAILABLE_MESSAGE.replace("onboarding", "page"));
  return buildView(input.data);
}

export async function getPerformanceFn(input: { data: PerformanceInput }) {
  return buildView(input.data);
}

// The staff side ------------------------------------------------------------------

export async function getPerformanceSetupFn(input: { data: { clientId: string } }) {
  const clientId = z.string().uuid().parse(input.data.clientId);
  const supabase = getServiceSupabase();
  const [client, locations, connections] = await Promise.all([
    supabase.from("clients").select("performance_visible, timezone").eq("id", clientId).single(),
    supabase
      .from("locations")
      .select("id, name")
      .eq("client_id", clientId)
      .eq("active", true)
      .order("name"),
    loadConnections(clientId),
  ]);
  if (client.error) throw client.error;
  if (locations.error) throw locations.error;
  const checks = await supabase
    .from("metric_checks")
    .select("*")
    .in(
      "connection_id",
      connections.map((c) => c.id),
    )
    .order("id", { ascending: false })
    .limit(100);
  if (checks.error) throw checks.error;
  const names = new Map(locations.data.map((l) => [String(l.id), String(l.name)]));
  const label = (c: Connection) =>
    c.location_id ? (names.get(c.location_id) ?? "A closed location") : "Whole business";
  const byId = new Map(connections.map((c) => [c.id, label(c)]));
  return {
    visible: Boolean(client.data.performance_visible),
    yesterday: addDays(dayIn(Date.now(), String(client.data.timezone)), -1),
    locations: locations.data.map((l) => ({ id: String(l.id), name: String(l.name) })),
    connections: connections.map((c) => ({
      id: c.id,
      label: label(c),
      account: c.ghl_location_id,
      lastSuccessAt: c.last_success_at,
      error: c.last_error,
      stopped: c.last_success_at !== null && Date.now() - Date.parse(c.last_success_at) > STALE_MS,
    })),
    checks: checks.data.map((k) => ({
      id: Number(k.id),
      label: byId.get(String(k.connection_id)) ?? "",
      metric: k.metric as Metric,
      from: String(k.from_day),
      to: String(k.to_day),
      ours: Number(k.ours),
      theirs: Number(k.theirs),
      note: String(k.note),
      actor: String(k.actor_name),
      at: String(k.created_at),
    })),
  };
}
export type PerformanceSetup = Awaited<ReturnType<typeof getPerformanceSetupFn>>;

const token = z
  .string()
  .trim()
  .regex(/^[\w.-]{20,3000}$/, "That doesn't look like a token.");
const connectSchema = z.object({
  clientId: z.string().uuid(),
  locationId: z.string().uuid().nullable(),
  account: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]{8,64}$/, "That doesn't look like a sub-account ID."),
  token,
});
export type ConnectInput = z.input<typeof connectSchema>;

/** Tries the token first, so a wrong one is never saved. */
async function tryToken(account: { token: string; locationId: string; timezone: string }) {
  const yesterday = addDays(dayIn(Date.now(), account.timezone), -1);
  try {
    await readDays(account, yesterday, yesterday);
    return null;
  } catch (err) {
    if (err instanceof GhlError) return err.message;
    throw err;
  }
}

export async function connectAccountFn(input: {
  data: ConnectInput;
}): Promise<{ error: string | null }> {
  const parsed = connectSchema.safeParse(input.data);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  const supabase = getServiceSupabase();
  const [client, location, used] = await Promise.all([
    supabase.from("clients").select("timezone").eq("id", d.clientId).single(),
    d.locationId
      ? supabase
          .from("locations")
          .select("timezone")
          .eq("id", d.locationId)
          .eq("client_id", d.clientId)
          .single()
      : { data: null, error: null },
    supabase
      .from("metric_connections")
      .select("client_id, location_id, ghl_location_id")
      .eq("active", true)
      .or(`ghl_location_id.eq.${d.account},client_id.eq.${d.clientId}`),
  ]);
  if (client.error) throw client.error;
  if (location.error) throw location.error;
  if (used.error) throw used.error;
  if (used.data.some((u) => u.ghl_location_id === d.account))
    return { error: "That sub-account is already connected." };
  // Whole business plus one of its locations would count the same things twice.
  const own = used.data.filter((u) => u.client_id === d.clientId);
  if (own.some((u) => u.location_id === d.locationId || !u.location_id || !d.locationId))
    return { error: "That would count the same business twice. Disconnect the other one first." };

  const timezone = String(location.data?.timezone ?? client.data.timezone);
  const error = await tryToken({ token: d.token, locationId: d.account, timezone });
  if (error) return { error };
  const id = crypto.randomUUID();
  await setSecret(tokenName(id), d.token);
  const saved = await supabase.from("metric_connections").insert({
    id,
    client_id: d.clientId,
    location_id: d.locationId,
    ghl_location_id: d.account,
    timezone,
    next_day: addDays(dayIn(Date.now(), timezone), -HISTORY_DAYS),
  });
  if (saved.error) {
    await setSecret(tokenName(id), null);
    throw saved.error;
  }
  return { error: null };
}

const connectionSchema = z.object({ connectionId: z.string().uuid() });

export async function replaceTokenFn(input: {
  data: { connectionId: string; token: string };
}): Promise<{ error: string | null }> {
  const { connectionId } = connectionSchema.parse(input.data);
  const parsed = token.safeParse(input.data.token);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = getServiceSupabase();
  const c = await supabase
    .from("metric_connections")
    .select("ghl_location_id, timezone")
    .eq("id", connectionId)
    .eq("active", true)
    .single();
  if (c.error) throw c.error;
  const error = await tryToken({
    token: parsed.data,
    locationId: String(c.data.ghl_location_id),
    timezone: String(c.data.timezone),
  });
  if (error) return { error };
  await setSecret(tokenName(connectionId), parsed.data);
  const saved = await supabase
    .from("metric_connections")
    .update({ next_sync_at: new Date().toISOString(), last_error: null, last_error_at: null })
    .eq("id", connectionId);
  if (saved.error) throw saved.error;
  return { error: null };
}

/** Forgets the token and stops updating. The numbers already collected stay stored. */
export async function disconnectAccountFn(input: { data: { connectionId: string } }) {
  const { connectionId } = connectionSchema.parse(input.data);
  await setSecret(tokenName(connectionId), null);
  const { error } = await getServiceSupabase()
    .from("metric_connections")
    .update({ active: false })
    .eq("id", connectionId);
  if (error) throw error;
  return { ok: true };
}

export async function setPerformanceVisibleFn(input: {
  data: { clientId: string; visible: boolean };
}) {
  const d = z.object({ clientId: z.string().uuid(), visible: z.boolean() }).parse(input.data);
  const { error } = await getServiceSupabase()
    .from("clients")
    .update({ performance_visible: d.visible })
    .eq("id", d.clientId);
  if (error) throw error;
  return { ok: true };
}

const checkSchema = z.object({
  connectionId: z.string().uuid(),
  metric: z.enum(METRICS),
  from: z.string().date("Pick the first day."),
  to: z.string().date("Pick the last day."),
  theirs: z.number().int().min(0).max(10_000_000),
  note: z.string().trim().max(500).default(""),
});
export type CheckInput = z.input<typeof checkSchema>;

export async function addCheckFn(input: {
  data: CheckInput;
  actor: { name: string };
}): Promise<{ error: string | null }> {
  const parsed = checkSchema.safeParse(input.data);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  if (d.to < d.from) return { error: "The last day is before the first day." };
  const rows = (await loadDays([d.connectionId], d.from, d.to)).filter(
    (r) => r.metric === d.metric,
  );
  const days = (Date.parse(d.to) - Date.parse(d.from)) / 86_400_000 + 1;
  if (rows.length < days) return { error: "We don't have every one of those days yet." };
  const { error } = await getServiceSupabase()
    .from("metric_checks")
    .insert({
      connection_id: d.connectionId,
      metric: d.metric,
      from_day: d.from,
      to_day: d.to,
      ours: rows.reduce((a, r) => a + r.value, 0),
      theirs: d.theirs,
      note: d.note,
      actor_name: input.actor.name,
    });
  if (error) throw error;
  return { error: null };
}
