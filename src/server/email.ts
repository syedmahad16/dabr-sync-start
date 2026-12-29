import { z } from "zod";
import { getEnv, getServiceSupabase } from "@/server/db";
import { getSecret, setSecret } from "@/server/secrets";
import { buildEmail, linkEmail, type EmailContent, type EmailItem } from "@/lib/email-content";

/**
 * Email goes out through Resend. Everything about that service is in deliver(),
 * so using another one means changing that function and nothing else.
 */
const KEY_NAME = "resend_api_key";
const SEND_GAP_MS = 600; // Resend allows a few emails a second.

interface Outgoing extends EmailContent {
  from: string;
  replyTo: string | null;
  to: string;
}
type Delivery =
  | { ok: true }
  | {
      ok: false;
      error: string;
      /** Worth trying again later. */
      retry: boolean;
      /** False when we don't know whether it went out. */
      notSent: boolean;
    };

async function deliver(m: Outgoing, apiKey: string, id: string): Promise<Delivery> {
  let res: Response;
  try {
    res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
        // The same id is only ever delivered once, however often we ask.
        "idempotency-key": id,
      },
      body: JSON.stringify({
        from: m.from,
        to: [m.to],
        subject: m.subject,
        text: m.text,
        html: m.html,
        ...(m.replyTo ? { reply_to: m.replyTo } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return { ok: false, error: "The email service didn't answer.", retry: true, notSent: false };
  }
  if (res.ok) return { ok: true };
  const said = ((await res.json().catch(() => null)) as { message?: unknown } | null)?.message;
  console.error("[email] not sent, status", res.status);
  const failed = (error: string, retry: boolean): Delivery => ({
    ok: false,
    error,
    retry,
    notSent: true,
  });
  if (res.status === 401) return failed("The email key isn't accepted. Paste it again.", true);
  if (res.status === 403)
    return failed(
      "Resend refused it. Usually the sender's domain isn't verified there yet, or the key can't send.",
      true,
    );
  if (res.status === 409)
    return { ok: false, error: "Already being sent.", retry: true, notSent: false };
  if (res.status === 429 || res.status >= 500) return failed("The email service is busy.", true);
  return failed(typeof said === "string" ? said.slice(0, 300) : `Refused (${res.status}).`, false);
}

interface EmailConfig {
  mode: "off" | "only_to" | "everyone";
  onlyTo: string[];
  from: string | null;
  replyTo: string | null;
  appUrl: string | null;
  apiKey: string | null;
}

async function loadConfig(): Promise<EmailConfig> {
  const env = getEnv();
  const [{ data, error }, saved] = await Promise.all([
    getServiceSupabase()
      .from("email_settings")
      .select("mode, only_to, from_email, reply_to, app_url")
      .single(),
    getSecret(KEY_NAME),
  ]);
  if (error) throw error;
  return {
    mode: data.mode as EmailConfig["mode"],
    onlyTo: data.only_to as string[],
    from: (data.from_email as string | null) || env.EMAIL_FROM || null,
    replyTo: (data.reply_to as string | null) || null,
    appUrl: (data.app_url as string | null) || env.APP_URL || null,
    apiKey: saved || env.RESEND_API_KEY || null,
  };
}

const ready = (c: EmailConfig) => Boolean(c.apiKey && c.from && c.appUrl);

/** False means staff copy links instead. */
export async function emailConfigured(): Promise<boolean> {
  const c = await loadConfig();
  return ready(c) && c.mode !== "off";
}

/** The address people open, when it has been saved. */
export async function savedAppUrl(): Promise<string | null> {
  return (await loadConfig()).appUrl;
}

/** Invites and password links go out straight away. Returns false if not sent. */
export async function sendLinkEmail(m: {
  to: string;
  subject: string;
  text: string;
  button: string;
  url: string;
}): Promise<boolean> {
  const c = await loadConfig();
  if (!ready(c) || c.mode === "off") return false;
  if (c.mode === "only_to" && !c.onlyTo.includes(m.to.toLowerCase())) return false;
  const res = await deliver(
    { ...linkEmail(m), from: c.from!, replyTo: c.replyTo, to: m.to },
    c.apiKey!,
    crypto.randomUUID(),
  );
  return res.ok;
}

interface EmailRow {
  id: string;
  to_email: string;
  audience: "staff" | "client";
  payload: Outgoing | null;
}

/** Sends what is waiting. Safe to run twice at once. Returns how many went out. */
export async function sendWaitingEmails(): Promise<number> {
  const c = await loadConfig();
  if (!ready(c) || c.mode === "off") return 0;
  const supabase = getServiceSupabase();
  const grouped = await supabase.rpc("email_group", {});
  if (grouped.error) throw grouped.error;
  const claimed = await supabase.rpc("email_claim", {});
  if (claimed.error) throw claimed.error;

  let sent = 0;
  for (const e of (claimed.data ?? []) as EmailRow[]) {
    const payload = e.payload ?? (await compose(e, c));
    // Saved first, so a retry after a crash sends exactly the same email.
    if (!e.payload) await save(e.id, { payload, subject: payload.subject });
    const res = await deliver(payload, c.apiKey!, e.id);
    if (res.ok) {
      sent++;
      await save(e.id, { status: "sent", sent_at: new Date().toISOString(), error: null });
    } else {
      await save(e.id, {
        error: res.error,
        ...(res.retry ? {} : { status: "failed" }),
        // Nothing went out, so the next try may use corrected settings.
        ...(res.notSent ? { payload: null } : {}),
      });
    }
    await new Promise((r) => setTimeout(r, SEND_GAP_MS));
  }
  return sent;
}

async function save(id: string, values: Record<string, unknown>) {
  const { error } = await getServiceSupabase().from("emails").update(values).eq("id", id);
  if (error) throw error;
}

async function compose(e: EmailRow, c: EmailConfig): Promise<Outgoing> {
  const { data, error } = await getServiceSupabase()
    .from("email_items")
    .select("kind, path, title, detail, clients(name)")
    .eq("email_id", e.id)
    .order("id");
  if (error) throw error;
  const items = data.map((i): EmailItem => ({
    kind: i.kind as EmailItem["kind"],
    path: String(i.path),
    title: String(i.title),
    detail: String(i.detail),
    client: (i.clients as unknown as { name: string } | null)?.name ?? "A client",
  }));
  return {
    ...buildEmail(e.audience, items, c.appUrl!),
    from: c.from!,
    replyTo: c.replyTo,
    to: e.to_email,
  };
}

// The staff page ------------------------------------------------------------------

export async function getEmailSettingsFn() {
  const supabase = getServiceSupabase();
  const [c, settings, recent] = await Promise.all([
    loadConfig(),
    supabase.from("email_settings").select("last_run_at").single(),
    supabase
      .from("emails")
      .select("id, to_email, status, subject, error, created_at, sent_at")
      .order("created_at", { ascending: false })
      .limit(50),
  ]);
  if (settings.error) throw settings.error;
  if (recent.error) throw recent.error;
  return {
    hasKey: Boolean(c.apiKey),
    from: c.from ?? "",
    replyTo: c.replyTo ?? "",
    appUrl: c.appUrl ?? "",
    mode: c.mode,
    onlyTo: c.onlyTo,
    lastRunAt: settings.data.last_run_at as string | null,
    recent: recent.data.map((e) => ({
      id: String(e.id),
      to: String(e.to_email),
      status: e.status as "pending" | "sent" | "failed" | "held_back",
      subject: e.subject as string | null,
      error: e.error as string | null,
      at: String(e.sent_at ?? e.created_at),
    })),
  };
}
export type EmailSettings = Awaited<ReturnType<typeof getEmailSettingsFn>>;

const address = z.string().trim().toLowerCase().email("That email address doesn't look right.");
/** "DABR <hello@dabr.ai>" or just the address. */
const sender = z
  .string()
  .trim()
  .max(200)
  .refine(
    (s) => address.safeParse(/^[^<>\r\n]*<([^<>]+)>$/.exec(s)?.[1] ?? s).success,
    "Write the sender as DABR <hello@your-domain.com>.",
  );
const settingsSchema = z.object({
  /** Empty keeps the key that is there. */
  apiKey: z.string().trim().max(300).regex(/^\S*$/, "The key has a space in it.").default(""),
  from: sender,
  replyTo: z.union([z.literal(""), address]),
  appUrl: z
    .string()
    .trim()
    .transform((s) => {
      try {
        return new URL(s).origin;
      } catch {
        return "";
      }
    })
    .refine((s) => /^https:\/\/[^/]+\.[^/]+$/.test(s), "Use the address that starts with https://"),
  mode: z.enum(["off", "only_to", "everyone"]),
  onlyTo: z.array(address).max(50),
});
export type EmailSettingsInput = z.input<typeof settingsSchema>;

export async function saveEmailSettingsFn(input: {
  data: EmailSettingsInput;
}): Promise<{ error: string | null }> {
  const parsed = settingsSchema.safeParse(input.data);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  if (d.mode === "only_to" && d.onlyTo.length === 0)
    return { error: "Add at least one address to send to." };
  if (d.mode !== "off" && !d.apiKey && !(await loadConfig()).apiKey)
    return { error: "Paste the email key first." };
  if (d.apiKey) await setSecret(KEY_NAME, d.apiKey);
  const { error } = await getServiceSupabase()
    .from("email_settings")
    .update({
      mode: d.mode,
      only_to: d.onlyTo,
      from_email: d.from,
      reply_to: d.replyTo || null,
      app_url: d.appUrl,
      updated_at: new Date().toISOString(),
    })
    .eq("id", true);
  if (error) throw error;
  return { error: null };
}

/** Sends one email to the person who pressed the button, whatever the mode is. */
export async function sendTestEmailFn(input: { to: string }): Promise<{ error: string | null }> {
  const c = await loadConfig();
  if (!ready(c)) return { error: "Save the key, the sender and the portal's address first." };
  const res = await deliver(
    {
      ...linkEmail({
        subject: "Email is connected to the DABR portal",
        text: "This is the test you asked for. Alerts will come from this address.",
        button: "Open the portal",
        url: c.appUrl!,
      }),
      from: c.from!,
      replyTo: c.replyTo,
      to: input.to,
    },
    c.apiKey!,
    crypto.randomUUID(),
  );
  return { error: res.ok ? null : res.error };
}

export async function retryEmailFn(input: { data: { emailId: string } }) {
  const { emailId } = z.object({ emailId: z.string().uuid() }).parse(input.data);
  const { error } = await getServiceSupabase()
    .from("emails")
    .update({
      status: "pending",
      attempts: 0,
      first_attempt_at: null,
      created_at: new Date().toISOString(),
      next_attempt_at: new Date().toISOString(),
    })
    .eq("id", emailId)
    .in("status", ["failed", "held_back"]);
  if (error) throw error;
  return { ok: true };
}
