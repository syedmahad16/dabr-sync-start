import { getEnv } from "@/server/db";

/** Emailing is optional: without these settings staff copy links instead. */
export function emailConfigured(): boolean {
  const env = getEnv();
  return Boolean(env.RESEND_API_KEY && env.EMAIL_FROM && env.APP_URL);
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Sends one short email with a single button. Returns false if it wasn't sent. */
export async function sendLinkEmail(m: {
  to: string;
  subject: string;
  text: string;
  button: string;
  url: string;
}): Promise<boolean> {
  if (!emailConfigured()) return false;
  const env = getEnv();
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1f1933;max-width:480px">
<p>${escapeHtml(m.text)}</p>
<p><a href="${escapeHtml(m.url)}" style="display:inline-block;background:#8b3dff;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">${escapeHtml(m.button)}</a></p>
<p style="color:#6b6580;font-size:13px">Or open this link: ${escapeHtml(m.url)}</p></div>`;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from: env.EMAIL_FROM,
        to: [m.to],
        subject: m.subject,
        text: `${m.text}\n\n${m.button}: ${m.url}`,
        html,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error("[email] not sent, status", res.status);
    return res.ok;
  } catch {
    console.error("[email] not sent: the email service didn't answer");
    return false;
  }
}
