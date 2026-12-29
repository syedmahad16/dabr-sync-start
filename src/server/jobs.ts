import { getServiceSupabase } from "@/server/db";
import { sendWaitingEmails } from "@/server/email";
import { collectMetrics } from "@/server/performance";
import { queueReminders } from "@/server/reminders";

/** Only the database's own schedule knows the key. */
export async function isJobCall(authorization: string | null): Promise<boolean> {
  const given = /^Bearer (\S{20,200})$/.exec(authorization ?? "")?.[1];
  if (!given) return false;
  const { data, error } = await getServiceSupabase().from("job_key").select("secret").single();
  if (error) throw error;
  const hash = async (s: string) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  const [a, b] = await Promise.all([hash(given), hash(String(data.secret))]);
  return a.reduce((diff, x, i) => diff | (x ^ b[i]), 0) === 0;
}

/** Everything that runs by itself. One part failing doesn't stop the others. */
export async function runJobs(): Promise<Record<string, number | "failed">> {
  const parts: Record<string, () => Promise<number>> = {
    reminders: () => queueReminders(),
    emails: sendWaitingEmails,
    performance: () => collectMetrics(),
  };
  const result: Record<string, number | "failed"> = {};
  for (const [name, run] of Object.entries(parts)) {
    try {
      result[name] = await run();
    } catch (err) {
      console.error(`[jobs] ${name} failed`, err instanceof Error ? err.message : err);
      result[name] = "failed";
    }
  }
  const { error } = await getServiceSupabase()
    .from("email_settings")
    .update({ last_run_at: new Date().toISOString() })
    .eq("id", true);
  if (error) console.error("[jobs] couldn't record the run", error.message);
  return result;
}
