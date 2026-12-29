import { z } from "zod";
import { getServiceSupabase } from "@/server/db";
import { actionFor, stepsToDo } from "@/lib/portal-progress";
import { buildPortalView } from "@/lib/portal-view";
import { isClientDaytime, reminderDue, reminderText } from "@/lib/reminders";
import type { ProjectRow, RequirementRow } from "@/lib/types";

const CHECK_EVERY_MS = 30 * 60_000;
/** After a weekend two reminders could both be due; leave room between them. */
const MIN_GAP_MS = 44 * 3_600_000;

/** Queues one reminder per client whose steps have gone quiet. Safe to repeat. */
export async function queueReminders(now = Date.now()): Promise<number> {
  const supabase = getServiceSupabase();
  const settings = await supabase.from("email_settings").select("mode, last_reminders_at").single();
  if (settings.error) throw settings.error;
  if (settings.data.mode === "off") return 0;
  if (now - Date.parse(settings.data.last_reminders_at ?? "1970-01-01") < CHECK_EVERY_MS) return 0;

  const clients = await supabase
    .from("clients")
    .select(
      "id, name, timezone, client_members(user_id, status, updated_at), projects(id, archived_at)",
    )
    .eq("status", "active")
    .eq("reminders_paused", false);
  if (clients.error) throw clients.error;

  let queued = 0;
  for (const c of clients.data) {
    const members = c.client_members.filter((m) => m.status === "active" && m.user_id);
    const projects = c.projects.filter((p) => !p.archived_at).map((p) => String(p.id));
    if (!members.length || !projects.length || !isClientDaytime(now, String(c.timezone))) continue;
    try {
      queued += await remindClient(
        { id: String(c.id), name: String(c.name) },
        projects,
        members.map((m) => ({ userId: String(m.user_id), since: Date.parse(m.updated_at) })),
        now,
      );
    } catch (err) {
      // One client's problem must not stop everyone else's reminders.
      console.error("[reminders] skipped a client", err instanceof Error ? err.message : err);
    }
  }
  const { error } = await supabase
    .from("email_settings")
    .update({ last_reminders_at: new Date(now).toISOString() })
    .eq("id", true);
  if (error) throw error;
  return queued;
}

async function remindClient(
  client: { id: string; name: string },
  projectIds: string[],
  members: Array<{ userId: string; since: number }>,
  now: number,
): Promise<number> {
  const supabase = getServiceSupabase();
  const steps: string[] = [];
  const waiting: string[] = [];
  let quietSince = 0;
  for (const projectId of projectIds) {
    const [project, reqs, event, draft] = await Promise.all([
      supabase.from("projects").select("*").eq("id", projectId).single(),
      supabase.from("requirements").select("*").eq("project_id", projectId),
      supabase
        .from("events")
        .select("created_at")
        .eq("project_id", projectId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("requirement_drafts")
        .select("updated_at")
        .eq("project_id", projectId)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    for (const r of [project, reqs, event, draft]) if (r.error) throw r.error;
    // The same list the client sees, so nothing that waits on DABR counts.
    const view = buildPortalView(project.data as ProjectRow, reqs.data as RequirementRow[], [], []);
    const todo = stepsToDo(view.requirements);
    if (todo.length === 0) continue;
    waiting.push(projectId);
    steps.push(...todo.map(actionFor));
    quietSince = Math.max(
      quietSince,
      Date.parse(project.data.created_at),
      ...[event.data?.created_at, draft.data?.updated_at].flatMap((d) => (d ? Date.parse(d) : [])),
    );
  }
  if (steps.length === 0) return 0;

  const last = await supabase
    .from("email_items")
    .select("created_at")
    .eq("client_id", client.id)
    .eq("kind", "reminder")
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (last.error) throw last.error;
  if (last.data && now - Date.parse(last.data.created_at) < MIN_GAP_MS) return 0;

  const rows = [];
  for (const m of members) {
    // Someone who only just got access hasn't been quiet yet.
    const since = Math.max(quietSince, m.since);
    const day = reminderDue(since, now);
    if (!day) continue;
    const user = await supabase.auth.admin.getUserById(m.userId);
    const email = user.data.user?.email?.toLowerCase();
    if (!email) continue;
    const { subject, text } = reminderText(day, client.name, steps);
    rows.push({
      to_email: email,
      audience: "client",
      client_id: client.id,
      kind: "reminder",
      path: waiting.length === 1 ? `/portal/${waiting[0]}` : "/home",
      title: subject,
      detail: text,
      dedupe_key: `reminder:${client.id}:${day}:${new Date(since).toISOString()}:${email}`,
    });
  }
  if (rows.length === 0) return 0;
  const saved = await supabase
    .from("email_items")
    .upsert(rows, { onConflict: "dedupe_key", ignoreDuplicates: true })
    .select("id");
  if (saved.error) throw saved.error;
  return saved.data.length;
}

export async function pauseRemindersFn(input: { data: { clientId: string; paused: boolean } }) {
  const d = z.object({ clientId: z.string().uuid(), paused: z.boolean() }).parse(input.data);
  const { error } = await getServiceSupabase()
    .from("clients")
    .update({ reminders_paused: d.paused })
    .eq("id", d.clientId);
  if (error) throw error;
  return { ok: true };
}
