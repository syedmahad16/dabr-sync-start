/**
 * Built-in know-how the question planner uses to spot future blockers.
 *
 * - MODULE_BLOCKERS: things that commonly stall each kind of deliverable if
 *   nobody asks about them up front.
 * - PLATFORMS: third-party systems that often appear in a scope, with what the
 *   agency usually needs from the client before it can build against them.
 *
 * This is a starting point for the AI, not a fixed list: it only asks what the
 * scope actually needs, and skips anything the preset checklist already covers.
 * Add to it whenever a project gets stuck on something nobody asked for.
 */

export const MODULE_BLOCKERS: Record<string, string[]> = {
  core: [
    "Who signs off on each deliverable, and who is the day-to-day contact if different",
    "Hard deadlines or launch dates (events, promotions, seasonal openings)",
    "Every location the scope covers, with its address, phone and hours",
  ],
  voice_ai: [
    "Business hours per location, plus holiday/closure hours",
    "What the AI should do after hours (take a message, book, transfer, voicemail)",
    "Services/offers the AI may talk about, with prices or price ranges it may quote",
    "Frequently asked questions and the approved answers (or a link to them)",
    "When to transfer to a human, to whom, and what happens if nobody picks up",
    "Things the AI must never say or promise (medical/legal advice, discounts, guarantees)",
    "Languages the AI must handle",
    "Whether calls may be recorded and any disclosure the business must play",
    "Whether existing numbers are being ported or forwarded, and who owns the carrier account",
  ],
  booking: [
    "The bookable services/classes, their durations and which staff/rooms they need",
    "Cancellation, no-show and deposit policies the AI or calendar must follow",
    "New vs existing customer rules (intro offers, intake forms required first)",
    "Booking platform plan/tier, since some plans block API or integration access",
  ],
  website: [
    "Page list / sitemap and any pages that must stay (with their URLs, for redirects)",
    "Who writes the copy, and the deadline for it",
    "Reference sites the client likes and dislikes",
    "Forms needed on the site and where each submission should go",
    "Tracking to keep or add (Google Analytics, Tag Manager, Meta pixel)",
    "Legal pages (privacy, terms, accessibility) and who supplies the wording",
  ],
  domain: [
    "Whether business email runs on the domain (MX records must not break)",
    "Who controls the DNS today (registrar, Cloudflare, old web developer)",
  ],
  a2p: [
    "The website must show the same legal business name and address as the EIN records",
    "(DABR writes the use cases, sample messages and opt-in/opt-out wording itself: don't ask the client)",
  ],
  ai_chat: [
    "Where the assistant replies: SMS, website chat widget, Facebook/Instagram DMs",
    "When it replies: always, after hours only, or when the team hasn't answered",
    "Services, prices, current offers and FAQs it may talk about",
    "Things it must never say or promise (medical advice, results, discounts)",
    "When to hand a conversation to a person, and who gets it",
    "Whether it books appointments directly or sends a booking link",
  ],
  ghl_buildout: [
    "Team members who need GHL logins, with their role/permissions",
    "Pipelines and their stages as the client thinks about them today",
    "Domain/subdomain for sending email, and access to its DNS (for SPF/DKIM)",
    "Existing automations or tools being replaced, and what must be switched off at launch",
    "Which numbers send SMS and whether new numbers must be bought",
    "Reports/KPIs the client wants to see",
  ],
};

export interface PlatformInfo {
  name: string;
  /** Lowercase words or phrases that mean this platform is in scope. */
  match: RegExp;
  needs: string[];
}

export const PLATFORMS: PlatformInfo[] = [
  {
    name: "Mindbody",
    match: /\bmind\s?body\b/i,
    needs: [
      "Site ID for every location",
      "Owner approval of the API/integration activation (activation link or code from Mindbody)",
      "A staff login with the right permission level for the agency",
      "Which class/appointment types the AI may book",
    ],
  },
  {
    name: "Jane App",
    match: /\bjane\s?(app)?\b/i,
    needs: [
      "Jane clinic URL",
      "Whether online booking is turned on, and which practitioners/treatments are public",
      "Staff access for the agency",
    ],
  },
  {
    name: "Yardi",
    match: /\byardi\b/i,
    needs: [
      "Which Yardi product (Voyager, Breeze, RentCafe)",
      "Property IDs per community",
      "Approval for API/interface access, which Yardi may charge for and take weeks",
    ],
  },
  {
    name: "Gingr",
    match: /\bgingr\b/i,
    needs: ["Gingr subdomain", "API key from the Gingr admin", "Location IDs if several sites"],
  },
  {
    name: "Acuity / Squarespace Scheduling",
    match: /\bacuity\b/i,
    needs: [
      "Plan that allows API/integrations",
      "Calendar names to use",
      "Admin access or API key",
    ],
  },
  {
    name: "Calendly",
    match: /\bcalendly\b/i,
    needs: [
      "Paid plan (needed for integrations)",
      "Event types to connect",
      "Account owner access",
    ],
  },
  {
    name: "Square",
    match: /\bsquare\s?(up|appointments|pos|payments)\b/i,
    needs: ["Location IDs", "Developer/app access approved by the account owner"],
  },
  {
    name: "Vagaro / Boulevard / Zenoti",
    match: /\b(vagaro|boulevard|zenoti|glossgenius|fresha)\b/i,
    needs: [
      "Whether the plan allows API or third-party integrations",
      "Location/business IDs",
      "Admin access for the agency",
    ],
  },
  {
    name: "ServiceTitan / Jobber / Housecall Pro",
    match: /\b(servicetitan|service titan|jobber|housecall\s?pro)\b/i,
    needs: [
      "API/integration access (often needs an add-on or support ticket)",
      "Job types and service areas the AI may book",
    ],
  },
  {
    name: "WordPress",
    match: /\bwordpress\b|\bwp\b/i,
    needs: ["Admin login for the agency", "Hosting company and hosting access", "Recent backup"],
  },
  {
    name: "Wix / Squarespace / Webflow / Shopify",
    match: /\b(wix|squarespace|webflow|shopify)\b/i,
    needs: ["Contributor/admin invite for the agency", "Who pays for the plan after launch"],
  },
  {
    name: "Domain registrars",
    match:
      /\b(godaddy|namecheap|cloudflare|google domains|squarespace domains|bluehost|hostgator)\b/i,
    needs: ["Delegate access or DNS access for the agency", "Whether email runs on the domain"],
  },
  {
    name: "Google Business Profile",
    match: /\bgoogle (business|my business|maps)\b|\bgbp\b|\breviews?\b/i,
    needs: ["Manager access to the profile for each location", "Review link per location"],
  },
  {
    name: "Meta (Facebook / Instagram)",
    match: /\b(meta|facebook|instagram|fb)\b/i,
    needs: [
      "Business Manager ID and partner access for the agency",
      "Ad account and page/Instagram account to connect",
      "Pixel/dataset ID if tracking is in scope",
    ],
  },
  {
    name: "Google Ads / Analytics",
    match: /\b(google ads|adwords|google analytics|ga4|tag manager|gtm)\b/i,
    needs: ["Account/customer IDs", "Admin or editor access for the agency"],
  },
  {
    name: "Stripe / payments",
    match: /\b(stripe|paypal|payments?|deposits?)\b/i,
    needs: ["Account owner to connect the payment account", "Currency, taxes and refund policy"],
  },
  {
    name: "QuickBooks / Xero",
    match: /\b(quickbooks|xero)\b/i,
    needs: ["Which data must sync and in which direction", "Admin approval of the connection"],
  },
  {
    name: "Zapier / Make",
    match: /\b(zapier|make\.com|integromat)\b/i,
    needs: ["Existing zaps/scenarios that must keep running or be retired", "Account access"],
  },
  {
    name: "Phone carriers / VoIP",
    match:
      /\b(ringcentral|twilio|vonage|grasshopper|dialpad|nextiva|8x8|comcast|spectrum|at&t|verizon)\b/i,
    needs: [
      "Account owner and account number/PIN (for porting or forwarding)",
      "Whether numbers will be ported, forwarded or replaced",
    ],
  },
  {
    name: "Email providers",
    match:
      /\b(google workspace|gmail|g suite|outlook|office 365|microsoft 365|mailchimp|klaviyo|constant contact)\b/i,
    needs: [
      "Who manages DNS for the sending domain (SPF/DKIM/DMARC)",
      "Existing lists/audiences to import and their consent status",
    ],
  },
];

/** Platforms whose names appear anywhere in the given text. */
export function detectPlatforms(text: string): PlatformInfo[] {
  return PLATFORMS.filter((p) => p.match.test(text));
}

/** A compact text block for the AI prompt. */
export function playbookForPrompt(modules: string[], platforms: PlatformInfo[]): string {
  const lines: string[] = [];
  for (const m of ["core", ...modules]) {
    const items = MODULE_BLOCKERS[m];
    if (!items) continue;
    lines.push(`[${m}]`, ...items.map((i) => `- ${i}`));
  }
  for (const p of platforms) {
    lines.push(`[platform: ${p.name}]`, ...p.needs.map((i) => `- ${i}`));
  }
  return lines.join("\n");
}
