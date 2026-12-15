/**
 * Client-side branding: clients never see "GHL" / "GoHighLevel". To them it is
 * DABR's own platform, so every text shown on the portal (and the client Ask AI's
 * replies) goes through clientText(). Admin screens keep the GHL wording.
 */
import type { RequirementContent, RequirementField } from "@/lib/requirement-content";

export const PLATFORM = "Dabr Platform";

const VENDOR = String.raw`(?:GHL|Go\s?High\s?Level|HighLevel|High\s?Level(?=\s+(?:account|sub|login|app|CRM)))`;
const SUB = String.raw`(?:sub[\s‐-―-]?account|subaccount)`;

const RULES: Array<[RegExp, string]> = [
  [
    new RegExp(String.raw`\baccess to ${VENDOR}\s+(?:${SUB}|account)\b`, "gi"),
    `access to your ${PLATFORM} account`,
  ],
  // "your GHL sub-account" / "a GoHighLevel account" -> "your Dabr Platform account"
  [new RegExp(String.raw`\b${VENDOR}\s+(?:${SUB}|account)s?\b`, "gi"), `${PLATFORM} account`],
  [
    new RegExp(String.raw`\b${VENDOR}\s+(?:build[\s-]?out|setup|set-up)\b`, "gi"),
    `${PLATFORM} setup`,
  ],
  [new RegExp(String.raw`\b${VENDOR}\s+(?:login|logins)\b`, "gi"), `${PLATFORM} login`],
  // "in GHL" -> "in the Dabr Platform"
  [
    new RegExp(
      String.raw`\b(in|into|to|from|on|with|inside|within|out of|through|via)\s+${VENDOR}\b`,
      "gi",
    ),
    `$1 the ${PLATFORM}`,
  ],
  [new RegExp(String.raw`\b(have|get|use|using)\s+${VENDOR}\b`, "gi"), `$1 a ${PLATFORM} account`],
  [new RegExp(String.raw`\b${VENDOR}'s\b`, "gi"), `${PLATFORM}'s`],
  [new RegExp(String.raw`\b${VENDOR}\b`, "gi"), PLATFORM],
  // Leftover vendor jargon: a bare "sub-account" is just their account.
  [new RegExp(String.raw`\b${SUB}(s?)\b`, "gi"), "account$1"],
  // Tidy-ups after the swaps.
  [/\bthe the\b/gi, "the"],
  [new RegExp(String.raw`\b(your|our|a|an|the) the ${PLATFORM}`, "gi"), `$1 ${PLATFORM}`],
  [new RegExp(String.raw`\ban ${PLATFORM}`, "g"), `a ${PLATFORM}`],
];

/** Swaps the vendor name for Dabr Platform. Keeps null/undefined as they are. */
export function clientText<T extends string | null | undefined>(s: T): T {
  if (!s) return s;
  let out: string = s;
  for (const [re, to] of RULES) out = out.replace(re, to);
  return out as T;
}

export function clientField(f: RequirementField): RequirementField {
  return {
    ...f,
    label: clientText(f.label),
    hint: clientText(f.hint),
    placeholder: clientText(f.placeholder),
    section: clientText(f.section),
    itemLabel: clientText(f.itemLabel),
    options: f.options?.map((o) => clientText(o)),
    subfields: f.subfields?.map(clientField),
  };
}

export function clientContent(c: RequirementContent): RequirementContent {
  return {
    ...c,
    why: clientText(c.why),
    review: clientText(c.review),
    steps: c.steps?.map((s) => clientText(s)),
    fields: c.fields?.map(clientField),
  };
}
