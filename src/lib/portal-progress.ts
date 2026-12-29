import { gateIndex } from "@/lib/domain";
import type { PortalStep } from "@/lib/portal-view";

const OPEN = new Set(["requested", "not_started", "rejected"]);
const TYPE_RANK: Record<string, number> = { info: 1, decision: 1, approval: 1, file: 2, access: 3 };
const MODULE_ORDER = [
  "core",
  "a2p",
  "voice_ai",
  "ai_chat",
  "booking",
  "website",
  "domain",
  "ghl_buildout",
];

/** Rulebook approvals of built work wait until DABR shares what to approve. */
export function awaitingOurDraft(r: PortalStep): boolean {
  return (
    r.type === "approval" &&
    Boolean(r.template_key) &&
    !r.template_key!.startsWith("core.") &&
    !(r.description ?? "").trim()
  );
}

/** Within a stage: core basics, then questions, then files, then access. Returned steps first. */
const sortKey = (r: PortalStep) =>
  (r.status === "rejected" ? 0 : 1) * 10_000 +
  gateIndex(r.gate) * 1_000 +
  (r.module === "core" ? 0 : (TYPE_RANK[r.type] ?? 4)) * 100 +
  Math.max(0, MODULE_ORDER.indexOf(r.module)) * 10 +
  (r.source === "custom" ? 1 : 0) -
  // Locations tick off services, so services come first; both before the rest.
  (r.template_key === "biz.services" ? 0.5 : r.template_key === "biz.locations" ? 0.25 : 0);

export const isOpenStep = (r: PortalStep) => OPEN.has(r.status);

export function stepsToDo(steps: PortalStep[]): PortalStep[] {
  return steps
    .filter((r) => isOpenStep(r) && !awaitingOurDraft(r))
    .sort((a, b) => sortKey(a) - sortKey(b));
}

/** What to do, as a short instruction. Anything else uses the step's own title. */
const ACTIONS: Record<string, string> = {
  "core.contact_confirmed": "Confirm your contact details",
  "core.scope_confirm": "Approve what we're setting up",
  "core.fees_ack": "Read and accept how usage is billed",
  "core.change_policy": "Read and accept how changes work",
  "a2p.registration_data": "Fill in your business details for text messages",
  "a2p.policy_pages_live": "Send us your Privacy and Terms pages",
  "biz.services": "List your services",
  "biz.locations": "Add your locations and opening hours",
  "biz.languages": "Pick the languages your AI should speak",
  "voice.voice_choice": "Choose your AI's voice",
  "voice.numbers": "Tell us which phone numbers to use",
  "voice.telecom_access": "Give us access to your phone provider",
  "web.brand_assets": "Add your logo and photos",
  "web.current_site_access": "Give us access to your website",
  "domain.registrar_identified": "Tell us where your domain is registered",
  "domain.access": "Give us access to your domain",
  "booking.access": "Give us access to your booking system",
};
export const actionFor = (r: PortalStep) => ACTIONS[r.template_key ?? ""] ?? r.title;

export interface PortalProgress {
  total: number;
  /** With DABR, waiting to be confirmed. */
  sent: number;
  /** Confirmed by DABR, or not needed. */
  confirmed: number;
  sentPct: number;
  confirmedPct: number;
  /** Why the bar may have gone back, in words the client can act on. */
  notes: string[];
}

/** Counts only the client's own steps. */
export function portalProgress(steps: PortalStep[]): PortalProgress {
  const total = steps.length;
  const sent = steps.filter((r) => r.status === "submitted").length;
  const confirmed = steps.filter((r) => r.status === "verified" || r.status === "waived").length;
  const returned = steps.filter((r) => r.status === "rejected").length;
  const first = Math.min(...steps.map((r) => Date.parse(r.created_at)));
  const added = steps.filter((r) => Date.parse(r.created_at) - first > 60 * 60_000).length;
  const s = (n: number) => (n === 1 ? "" : "s");
  const notes = [
    ...(returned
      ? [
          `${returned} step${s(returned)} came back to you, so ${returned === 1 ? "it isn't" : "they aren't"} counted as sent.`,
        ]
      : []),
    ...(added
      ? [`${added} step${s(added)} ${added === 1 ? "was" : "were"} added after you started.`]
      : []),
  ];
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  return {
    total,
    sent,
    confirmed,
    sentPct: pct(sent + confirmed),
    confirmedPct: pct(confirmed),
    notes,
  };
}
