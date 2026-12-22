const CANONICAL_MAP: Record<string, string> = {
  // A2P
  sms_monthly_volume_estimate: "a2p.monthly_volume",
  a2p_monthly_sms_estimate: "a2p.monthly_volume",
  estimated_monthly_sms_volume: "a2p.monthly_volume",
  monthly_sms_volume: "a2p.monthly_volume",
  legal_entity: "a2p.legal_name",
  legal_entity_name: "a2p.legal_name",
  legal_business_name: "a2p.legal_name",
  dba_name: "a2p.dba",
  ein: "a2p.ein_number",
  privacy_policy: "a2p.privacy_policy_url",
  terms_and_conditions: "a2p.terms_url",

  // Core
  business_name: "core.business_name",
  company_name: "core.business_name",
  primary_contact: "core.contact_name",
  contact_name: "core.contact_name",
  contact_email: "core.contact_email",
  contact_phone: "core.contact_phone",
  business_type: "core.business_type",
  locations: "core.locations",

  // Voice AI
  team_members: "voice.team_providers",
  team_providers: "voice.team_providers",
  providers: "voice.team_providers",
  transfer_number: "voice.fallback_number",
  fallback_number: "voice.fallback_number",
  human_fallback_number: "voice.fallback_number",
  ai_number: "voice.ai_phone_number",
  phone_provider: "voice.phone_system",
  notification_recipients: "voice.notifiers",

  // Booking & Domain
  booking_platform: "booking.platform",
  domain: "domain.url",
  website_domain: "domain.url",
  registrar: "domain.registrar",
  domain_registrar: "domain.registrar",

  // Rulebook switches (these turn requirements on/off, so aliases matter)
  booking_system: "booking.platform",
  scheduling_platform: "booking.platform",
  has_website: "website.has_current",
  has_current_website: "website.has_current",
  existing_website: "website.has_current",
  current_website: "website.has_current",
  website_has_current: "website.has_current",
  review_funnel: "ghl.review_funnel",
  wants_review_funnel: "ghl.review_funnel",
  reviews_funnel: "ghl.review_funnel",
  meta_ads: "ghl.meta_ads",
  facebook_ads: "ghl.meta_ads",
  runs_meta_ads: "ghl.meta_ads",
  integration_source: "ghl.integration_source",
  integration_platform: "ghl.integration_source",
  crm_integration: "ghl.integration_source",
  import_source: "ghl.import_source",
  contact_import: "ghl.import_source",
  contact_import_source: "ghl.import_source",
};

export function normalizeFactKey(rawKey: string): string {
  const cleaned = rawKey
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_")
    .replace(/[^a-z0-9_.]/g, "");

  return CANONICAL_MAP[cleaned] ?? cleaned;
}

/**
 * Normalizes a value for contradiction comparison so formatting-only
 * differences ("Scarsdale, Rye" vs "Scarsdale and Rye", "9:00 AM - 5:30 PM" vs "9 to 5:30")
 * are never flagged as contradictions.
 */
export function normalizeForComparison(val: unknown): string {
  return String(val ?? "")
    .toLowerCase()
    .replace(/\b(and|to)\b/g, " ")
    .replace(/[:.,\-–—/()]/g, " ")
    .replace(/\b(am|pm)\b/g, "")
    .replace(/\b0+(\d)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function isRealContradiction(a: unknown, b: unknown): boolean {
  const normA = normalizeForComparison(a);
  const normB = normalizeForComparison(b);
  if (!normA || !normB) return false;
  return normA !== normB;
}

export interface ExtractedFact {
  key: string;
  value: string;
  /** Which document it came from: sow | preexisting_qa | transcript | team */
  source: string;
  /** The literal quote or section the AI cited, if any. */
  quote?: string;
  confidence: "high" | "medium" | "low";
}

export interface Contradiction {
  fact_key: string;
  source_a: string;
  value_a: string;
  source_b: string;
  value_b: string;
  description: string;
  /** The sentences each value came from, so the admin can judge without rereading the scope. */
  quote_a?: string;
  quote_b?: string;
}

/**
 * Facts that are lists. Each part of a long scope names some of the items, so
 * different values are pieces of one list, not a disagreement: they are combined.
 */
export const LIST_FACT_KEYS = new Set([
  "core.deliverables",
  "core.locations",
  "core.fees",
  "voice.team_providers",
  "voice.notifiers",
  "ghl.import_source",
  "ghl.integration_source",
  "a2p.other_entities",
]);

/** "stripe connected ghl" contains "stripe"; "email" does not contain "ai". */
function containsWords(haystack: string, needle: string): boolean {
  return ` ${haystack} `.includes(` ${needle} `);
}

function splitListItems(value: string): string[] {
  return value
    .split(/\n|;|•|,(?![^()]*\))/)
    .map((p) => p.replace(/^\s*(?:[-*]|\d+[.)])\s*/, "").trim())
    .filter(Boolean);
}

/** Joins list values, dropping items already present (ignoring case and punctuation). */
export function combineListValues(values: string[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values)
    for (const item of splitListItems(v)) {
      const k = normalizeForComparison(item);
      if (!k || seen.has(k)) continue;
      // "Stripe payments" already covers "Stripe".
      if ([...seen].some((s) => containsWords(s, k))) continue;
      seen.add(k);
      out.push(item);
    }
  return out.join("; ");
}

/** True when one value just says more than the other ("Stripe" vs "Stripe (via GHL)"). */
function addsDetail(a: string, b: string): boolean {
  const na = normalizeForComparison(a);
  const nb = normalizeForComparison(b);
  return Boolean(na && nb) && (containsWords(na, nb) || containsWords(nb, na));
}

/**
 * Drafts saved before list facts were combined still carry those "conflicts":
 * fold them into the fact's value and drop them.
 */
export function foldListContradictions<F extends { key: string; value: string }>(
  facts: F[],
  contradictions: Contradiction[],
): { facts: F[]; contradictions: Contradiction[] } {
  const extra = new Map<string, string[]>();
  const kept = contradictions.filter((c) => {
    if (LIST_FACT_KEYS.has(c.fact_key) || addsDetail(c.value_a, c.value_b)) {
      extra.set(c.fact_key, [...(extra.get(c.fact_key) ?? []), c.value_a, c.value_b]);
      return false;
    }
    return true;
  });
  if (extra.size === 0) return { facts, contradictions };
  return {
    contradictions: kept,
    facts: facts.map((f) => {
      const more = extra.get(f.key);
      if (!more) return f;
      const value = LIST_FACT_KEYS.has(f.key)
        ? combineListValues([f.value, ...more])
        : [f.value, ...more].sort((x, y) => y.length - x.length)[0];
      return { ...f, value };
    }),
  };
}

/**
 * Merges facts across all chunks without dropping any facts.
 * Dedupes identical normalized values and flags only real contradictions.
 */
export function mergeExtractedFacts(chunkFacts: ExtractedFact[]): {
  facts: ExtractedFact[];
  contradictions: Contradiction[];
} {
  const byKey = new Map<string, ExtractedFact[]>();

  for (const f of chunkFacts) {
    const canonicalKey = normalizeFactKey(f.key);
    const normalizedFact: ExtractedFact = { ...f, key: canonicalKey };
    const list = byKey.get(canonicalKey) ?? [];
    list.push(normalizedFact);
    byKey.set(canonicalKey, list);
  }

  const merged: ExtractedFact[] = [];
  const contradictions: Contradiction[] = [];

  for (const [key, items] of byKey.entries()) {
    // Keep highest confidence item as primary, never drop distinct values
    const rank = { high: 3, medium: 2, low: 1 };
    const sorted = [...items].sort((a, b) => rank[b.confidence] - rank[a.confidence]);
    let primary = sorted[0];

    if (LIST_FACT_KEYS.has(key)) {
      // Pieces of one list: combine them.
      merged.push({ ...primary, value: combineListValues(sorted.map((f) => f.value)) });
      continue;
    }

    const seen: string[] = [];
    for (let i = 1; i < sorted.length; i++) {
      const candidate = sorted[i];
      if (!isRealContradiction(primary.value, candidate.value)) continue;
      // One value only adds detail to the other: keep the fuller one.
      if (addsDetail(primary.value, candidate.value)) {
        if (candidate.value.length > primary.value.length)
          primary = { ...primary, value: candidate.value, quote: candidate.quote ?? primary.quote };
        continue;
      }
      const sig = normalizeForComparison(candidate.value);
      if (seen.includes(sig)) continue;
      seen.push(sig);
      contradictions.push({
        fact_key: key,
        source_a: primary.source,
        value_a: primary.value,
        quote_a: primary.quote,
        source_b: candidate.source,
        value_b: candidate.value,
        quote_b: candidate.quote,
        description: `Conflicting values for ${key}: "${primary.value}" (${primary.source}) vs "${candidate.value}" (${candidate.source})`,
      });
    }
    merged.push(primary);
    // A contradiction made before the primary grew must still show the final primary value.
    for (const c of contradictions)
      if (c.fact_key === key) Object.assign(c, { value_a: primary.value, quote_a: primary.quote });
  }

  return { facts: merged, contradictions };
}
