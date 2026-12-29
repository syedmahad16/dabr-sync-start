import { clientText } from "@/lib/client-brand";

/** The wording of every alert. Only this file decides what an email says. */
export type EmailKind =
  | "ticket_new"
  | "ticket_reply"
  | "step_stuck"
  | "step_review"
  | "step_returned"
  | "ticket_started"
  | "ticket_waiting"
  | "ticket_message"
  | "ticket_done"
  | "ticket_estimate"
  | "reminder";

export interface EmailItem {
  kind: EmailKind;
  /** The exact place in the app. People who are signed out sign in first. */
  path: string;
  title: string;
  /** Reminders only: the whole message. */
  detail: string;
  /** Staff emails only: whose it is. */
  client: string;
}

const LINES: Record<EmailKind, (i: EmailItem) => { text: string; button: string }> = {
  ticket_new: (i) => ({ text: `New request from ${i.client}: ${i.title}`, button: "Open request" }),
  ticket_reply: (i) => ({ text: `${i.client} replied: ${i.title}`, button: "Read reply" }),
  step_stuck: (i) => ({
    text: `${i.client} needs help with a step: ${i.title}`,
    button: "Help them",
  }),
  step_review: (i) => ({
    text: `${i.client} sent a step to review: ${i.title}`,
    button: "Review it",
  }),
  step_returned: (i) => ({ text: `A step is back with you: ${i.title}`, button: "Open the step" }),
  ticket_started: (i) => ({ text: `We've started on your request: ${i.title}`, button: "See it" }),
  ticket_waiting: (i) => ({
    text: `We need your answer to carry on: ${i.title}`,
    button: "Answer",
  }),
  ticket_message: (i) => ({ text: `New message from DABR: ${i.title}`, button: "Read it" }),
  ticket_done: (i) => ({ text: `Your request is done: ${i.title}`, button: "See it" }),
  ticket_estimate: (i) => ({
    text: `DABR updated the time estimate: ${i.title}`,
    button: "See it",
  }),
  reminder: (i) => ({ text: i.detail, button: "Continue" }),
};

/** Drops what a newer line about the same thing already says. */
function tidy(items: EmailItem[]): EmailItem[] {
  const has = (kind: EmailKind, path: string) =>
    items.some((x) => x.kind === kind && x.path === path);
  return items.filter((i, at) => {
    if (i.kind === "ticket_message" && has("ticket_waiting", i.path)) return false;
    if (i.kind === "ticket_started" && has("ticket_done", i.path)) return false;
    return (
      items.findIndex((x) => x.kind === i.kind && x.path === i.path && x.title === i.title) === at
    );
  });
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export interface EmailContent {
  subject: string;
  text: string;
  html: string;
}

const MAX_LINES = 25;

/** One email from one or more items. */
export function buildEmail(
  audience: "staff" | "client",
  all: EmailItem[],
  baseUrl: string,
): EmailContent {
  const items = tidy(all);
  // Clients know the platform as DABR's own, whatever staff typed.
  const say = audience === "client" ? (s: string) => clientText(s) : (s: string) => s;
  const lines = items.slice(0, MAX_LINES).map((i) => {
    const l = LINES[i.kind](i);
    return { ...l, text: say(l.text), url: new URL(i.path, baseUrl).toString() };
  });
  const more = items.length - lines.length;
  const only = items.length === 1 ? items[0] : null;
  const subject = only
    ? only.kind === "reminder"
      ? say(only.title)
      : lines[0].text
    : audience === "staff"
      ? `${items.length} updates in the DABR portal`
      : `${items.length} updates from DABR`;
  const extra = more > 0 ? `And ${more} more in the portal.` : "";
  return {
    // One line, so nothing typed into a title can add email headers.
    subject: subject.replace(/\s+/g, " ").trim().slice(0, 150),
    text: [...lines.map((l) => `${l.text}\n${l.button}: ${l.url}`), extra]
      .filter(Boolean)
      .join("\n\n"),
    html: emailHtml(
      lines
        .map(
          (l) => `<p style="margin:0 0 10px;white-space:pre-line">${escapeHtml(l.text)}</p>
<p style="margin:0 0 26px">${emailButton(l.button, l.url)}</p>`,
        )
        .join("\n") + (extra ? `<p>${extra}</p>` : ""),
    ),
  };
}

const emailButton = (label: string, url: string) =>
  `<a href="${escapeHtml(url)}" style="display:inline-block;background:#8b3dff;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">${escapeHtml(label)}</a>`;
const emailHtml = (inner: string) =>
  `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1f1933;max-width:480px">${inner}</div>`;

/** Invites and password links: one message with one button. */
export function linkEmail(m: {
  subject: string;
  text: string;
  button: string;
  url: string;
}): EmailContent {
  return {
    subject: m.subject,
    text: `${m.text}\n\n${m.button}: ${m.url}`,
    html: emailHtml(`<p>${escapeHtml(m.text)}</p>
<p>${emailButton(m.button, m.url)}</p>
<p style="color:#6b6580;font-size:13px">Or open this link: ${escapeHtml(m.url)}</p>`),
  };
}
