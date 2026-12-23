/**
 * The fact keys the rulebook and build brief rely on.
 * The AI is given this list so it uses the exact keys, and the admin page
 * shows the "switch" facts explicitly so a requirement can never be skipped
 * just because the AI phrased a fact differently.
 */

export interface FactDefinition {
  key: string;
  label: string;
  module: string;
  kind: "yes_no" | "text";
  hint?: string;
  /** What the switch changes in the client's checklist, in plain words. */
  effect?: string;
}

/** Facts that turn rulebook requirements on or off (see rulebook-engine.evaluateCondition). */
export const RULEBOOK_SWITCHES: FactDefinition[] = [
  {
    key: "booking.platform",
    label: "Booking platform",
    module: "booking",
    kind: "text",
    hint: "Name of the booking system (e.g. Mindbody), or leave empty if none",
    effect:
      "Named: the client is asked for delegated access to it and its location/studio IDs. Empty: both are skipped.",
  },
  {
    key: "website.has_current",
    label: "Client already has a website",
    module: "website",
    kind: "yes_no",
    effect:
      "Yes: the client is asked for access to their current website. No: skipped (we build a fresh site).",
  },
  {
    key: "ghl.calendars_in_scope",
    label: "Setting up calendars for this client",
    module: "ghl_buildout",
    kind: "yes_no",
    effect:
      "Yes: the client is asked which calendars are needed. No: calendar setup questions are skipped.",
  },
  {
    key: "ghl.review_funnel",
    label: "Review funnel in scope",
    module: "ghl_buildout",
    kind: "yes_no",
    effect:
      "Yes: the client is asked for their Google review link. Yes or No: the “Review funnel needed?” question is skipped because it’s decided. Empty: the client is asked to decide.",
  },
  {
    key: "ghl.meta_ads",
    label: "Runs Meta (Facebook/Instagram) ads",
    module: "ghl_buildout",
    kind: "yes_no",
    effect:
      "Yes: the client is asked for access to Meta Business Manager (Facebook/Instagram lead forms and ads). No/empty: skipped.",
  },
  {
    key: "ghl.integration_source",
    label: "External system to integrate with GHL",
    module: "ghl_buildout",
    kind: "text",
    hint: "e.g. Yardi, Gingr, Jane; leave empty if none",
    effect:
      "Named: the client is asked for access to that system, an integration spec and who must never be contacted, and you get a field-mapping task. Empty: all skipped.",
  },
  {
    key: "ghl.import_source",
    label: "Contact list to import",
    module: "ghl_buildout",
    kind: "text",
    hint: "Where the contacts come from; leave empty if no import",
    effect:
      "Named: the client must mark SMS consent on every imported contact, and you get a consent check before import. Empty: skipped.",
  },
  {
    key: "ghl.existing_subaccount",
    label: "Client already has a GHL sub-account",
    module: "ghl_buildout",
    kind: "yes_no",
    hint: "No = DABR creates it, so we don't ask the client for access",
    effect:
      "No: DABR creates the sub-account, so the client isn't asked for GHL access. Yes or empty: the client is asked to give DABR access.",
  },
  {
    key: "ghl.subaccount_transfer",
    label: "Sub-account must move from another agency",
    module: "ghl_buildout",
    kind: "yes_no",
    effect:
      "Yes: the client is asked to move their sub-account from their previous agency to DABR. No/empty: skipped.",
  },
  {
    key: "payments.provider",
    label: "Payments taken through GHL (provider)",
    module: "ghl_buildout",
    kind: "text",
    hint: "The provider, e.g. Stripe; leave empty if payments stay in another system",
    effect:
      "Named (e.g. Stripe): the client is asked to connect that payment account to GHL and to give products, deposits and refund policy. Empty: skipped.",
  },
];

/** Rulebook switch facts that are yes/no decisions the client would otherwise be asked. */
export const DECISION_FACTS: Record<string, string> = {
  "ghl.review_funnel_decision": "ghl.review_funnel",
  "ghl.custom_dashboard_decision": "ghl.custom_dashboard",
};

export const FACT_CATALOG: FactDefinition[] = [
  { key: "core.business_name", label: "Business name", module: "core", kind: "text" },
  { key: "core.business_type", label: "Business type / industry", module: "core", kind: "text" },
  { key: "core.contact_name", label: "Primary contact name", module: "core", kind: "text" },
  { key: "core.contact_email", label: "Primary contact email", module: "core", kind: "text" },
  { key: "core.contact_phone", label: "Primary contact phone", module: "core", kind: "text" },
  { key: "core.locations", label: "Locations", module: "core", kind: "text" },
  {
    key: "core.fees",
    label: "Fees (setup, monthly, usage)",
    module: "core",
    kind: "text",
  },
  {
    key: "core.deliverables",
    label: "Deliverables in scope (short list)",
    module: "core",
    kind: "text",
  },
  {
    key: "ghl.custom_dashboard",
    label: "Custom dashboard in scope",
    module: "ghl_buildout",
    kind: "yes_no",
  },
  { key: "a2p.legal_name", label: "Legal business name", module: "a2p", kind: "text" },
  {
    key: "a2p.other_entities",
    label:
      "Other legal entities (a location or brand owned by a different company/LLC than the main one)",
    module: "a2p",
    kind: "text",
  },
  { key: "a2p.dba", label: "DBA / brand name", module: "a2p", kind: "text" },
  { key: "a2p.ein_number", label: "EIN", module: "a2p", kind: "text" },
  { key: "a2p.monthly_volume", label: "Estimated monthly SMS volume", module: "a2p", kind: "text" },
  { key: "a2p.privacy_policy_url", label: "Privacy policy URL", module: "a2p", kind: "text" },
  { key: "a2p.terms_url", label: "Terms URL", module: "a2p", kind: "text" },
  { key: "voice.ai_phone_number", label: "AI phone number", module: "voice_ai", kind: "text" },
  {
    key: "voice.fallback_number",
    label: "Human fallback number",
    module: "voice_ai",
    kind: "text",
  },
  { key: "voice.phone_system", label: "Phone provider", module: "voice_ai", kind: "text" },
  {
    key: "voice.team_providers",
    label: "Team members / providers",
    module: "voice_ai",
    kind: "text",
  },
  { key: "voice.notifiers", label: "Notification recipients", module: "voice_ai", kind: "text" },
  { key: "domain.url", label: "Domain", module: "domain", kind: "text" },
  { key: "domain.registrar", label: "Domain registrar", module: "domain", kind: "text" },
  ...RULEBOOK_SWITCHES,
];

/** Compact list for the AI prompt. */
export function factCatalogForPrompt(): string {
  return FACT_CATALOG.map(
    (f) => `- ${f.key}: ${f.label}${f.kind === "yes_no" ? ' (value "yes" or "no")' : ""}`,
  ).join("\n");
}

export function isYes(value: string | undefined | null): boolean {
  const v = (value ?? "").trim().toLowerCase();
  return v === "yes" || v === "true" || v === "y";
}

export function isNo(value: string | undefined | null): boolean {
  const v = (value ?? "").trim().toLowerCase();
  return v === "no" || v === "false" || v === "n";
}

/** "Unknown", "TBC", "not sure"...: something exists but nobody has named it yet. */
export function isUnknownValue(value: string | undefined | null): boolean {
  const v = (value ?? "").trim().toLowerCase();
  return /^(unknown|tbc|tbd|to be confirmed|to be determined|not sure|unsure|\?+)\b/.test(v);
}

/** Placeholders the AI sometimes returns instead of leaving a fact out. */
export function isPlaceholderValue(value: string | undefined | null): boolean {
  const v = (value ?? "").trim().toLowerCase();
  return (
    !v ||
    /^(inferred|not (mentioned|provided|specified|stated|given)|n\/?a|null|undefined|none provided|unspecified|-+)$/.test(
      v,
    )
  );
}

/**
 * True when a named thing exists, e.g. a booking platform. "none"/"no" are
 * absent; "none (GHL calendars)" counts as none too. "Unknown..." is NOT
 * present: requirements that need the platform's name (access, IDs) wait
 * until the client names it, and the rulebook re-runs when they do.
 */
export function isPresent(value: string | undefined | null): boolean {
  const v = (value ?? "").trim().toLowerCase();
  if (!v) return false;
  if (/^(none|no|null|n\/a|na|false|-)\b/.test(v)) return false;
  if (isUnknownValue(v) || isPlaceholderValue(v)) return false;
  return true;
}
