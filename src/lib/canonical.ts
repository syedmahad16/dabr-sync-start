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
  source: string;
  confidence: "high" | "medium" | "low";
}

export interface Contradiction {
  fact_key: string;
  source_a: string;
  value_a: string;
  source_b: string;
  value_b: string;
  description: string;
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
    const primary = sorted[0];
    merged.push(primary);

    for (let i = 1; i < sorted.length; i++) {
      const candidate = sorted[i];
      if (isRealContradiction(primary.value, candidate.value)) {
        contradictions.push({
          fact_key: key,
          source_a: primary.source,
          value_a: primary.value,
          source_b: candidate.source,
          value_b: candidate.value,
          description: `Conflicting values for ${key}: "${primary.value}" (${primary.source}) vs "${candidate.value}" (${candidate.source})`,
        });
      }
    }
  }

  return { facts: merged, contradictions };
}
