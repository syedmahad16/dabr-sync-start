/**
 * Client-facing content for each rulebook requirement: a short "why",
 * and the separate labelled fields the client fills in.
 * Keyed by requirement_templates.template_key. Custom questions created on the
 * admin page carry their own description + fields in the requirements row.
 */

import { describeWeek, hoursSchema, type Hours } from "@/lib/business-details";

export type FieldInputType =
  | "text"
  | "tel"
  | "email"
  | "url"
  | "textarea"
  | "choice"
  | "group"
  /** Weekly hours and closures, stored as JSON. */
  | "hours"
  | "timezone"
  /** Ticks from the client's own services. Empty means all of them. */
  | "services"
  /** One voice, or "You pick for me". */
  | "voice"
  /** One language per line. */
  | "languages";

export const PICK_FOR_ME = "You pick for me";
/** Stored when a location offers none of the services (empty means all). */
export const NO_SERVICES = "(none)";

export interface RequirementField {
  key: string;
  label: string;
  inputType: FieldInputType;
  placeholder?: string;
  /** Short help shown under the label. */
  hint?: string;
  options?: string[];
  optional?: boolean;
  /** Starts a new titled section in the form (shown above this field). */
  section?: string;
  /** Extra format check. */
  format?: "ein" | "zip";
  /** Show at half width next to its neighbour on wide screens. */
  half?: boolean;
  /** For inputType "group": a repeatable list ("Add another") of these sub-fields. */
  subfields?: RequirementField[];
  /** For groups: what one entry is called, e.g. "Location". */
  itemLabel?: string;
}

export interface RequirementContent {
  why: string;
  fields?: RequirementField[];
  /** Step-by-step help for access requests. "{invite}" becomes DABR's invite email. */
  steps?: string[];
  minutes?: number;
  /**
   * For approvals: the standard text the client agrees to, shown when the
   * requirement has no project-specific text of its own.
   */
  review?: string;
  /** Other words for what this asks, so the question planner doesn't ask it twice. */
  covers?: string[];
}

const YES_NO = ["Yes", "No"];
const NOT_SURE = "Not sure";

export const OPT_IN_METHODS = [
  "Unchecked SMS consent checkbox on a web form",
  "Customer texts us a keyword first",
  "Paper or in-person form with SMS consent wording",
  "Verbal consent on a phone call",
  "We don't collect SMS consent yet",
];
/** Opt-in answers carriers usually reject on their own. */
export const WEAK_OPT_IN = new Set([OPT_IN_METHODS[3], OPT_IN_METHODS[4]]);

export const REQUIREMENT_CONTENT: Record<string, RequirementContent> = {
  "core.contact_confirmed": {
    why: "So we always reach the right person with questions and approvals.",
    covers: [
      "primary contact",
      "main contact",
      "contact details",
      "contact information",
      "contact info",
      "point of contact",
    ],
    minutes: 2,
    fields: [
      { key: "contact_first_name", label: "First name", inputType: "text", half: true },
      { key: "contact_last_name", label: "Last name", inputType: "text", half: true },
      { key: "contact_email", label: "Email", inputType: "email" },
      { key: "contact_phone", label: "Mobile number", inputType: "tel" },
    ],
  },
  "core.scope_confirm": {
    why: "Confirms exactly what we are building, so nothing is missed or added by surprise.",
    minutes: 3,
    review:
      "The scope summary is being prepared by the DABR team. If you can see this, please tell us in the notes box.",
  },
  "core.fees_ack": {
    why: "Usage-based and third-party fees (carriers, phone numbers, software) are billed separately.",
    minutes: 1,
    review:
      "On top of the fees in your agreement, these are billed at cost as you use them:\n• Phone numbers and call minutes (Voice AI / LC Phone)\n• Text message segments and carrier fees, including the one-time A2P brand and campaign registration fees\n• Email sending\n• Any third-party software you choose to keep (booking, payments, scheduling...)\nCarrier fees are set by the carriers, not DABR.",
  },
  "core.change_policy": {
    why: "Anything outside the agreed scope becomes a change request with an hours estimate.",
    minutes: 1,
    review:
      "Anything not listed in your scope of work (new pages, extra automations, new integrations, a custom dashboard...) is a change request. We send you an hours estimate first, and only start once you approve it in writing.",
  },
  "a2p.registration_data": {
    why: "Phone carriers require these business details to register you for text messaging (A2P 10DLC). They must match your official documents exactly. DABR writes the messaging part of the registration (what you'll text about, sample messages, opt-in and opt-out wording) for you.",
    minutes: 10,
    fields: [
      {
        key: "friendly_name",
        label: "Friendly business name",
        hint: "The name your customers or leads know you by",
        inputType: "text",
        section: "Business basics",
      },
      {
        key: "legal_name",
        label: "Legal business name",
        hint: "Registered name on official business documents",
        inputType: "text",
      },
      {
        key: "business_email",
        label: "Business email",
        hint: "Primary business email address",
        inputType: "email",
        half: true,
      },
      {
        key: "business_phone",
        label: "Business phone",
        hint: "Primary business phone number",
        inputType: "tel",
        half: true,
      },
      {
        key: "business_niche",
        label: "Business niche",
        hint: "The specific service or product you offer",
        inputType: "text",
      },
      { key: "street", label: "Street address", inputType: "text", section: "Business address" },
      { key: "city", label: "City", inputType: "text", half: true },
      { key: "state", label: "State", inputType: "text", half: true },
      { key: "zip", label: "ZIP code", inputType: "text", format: "zip", half: true },
      {
        key: "rep_first_name",
        label: "First name",
        inputType: "text",
        half: true,
        section: "Authorized representative",
      },
      { key: "rep_last_name", label: "Last name", inputType: "text", half: true },
      { key: "rep_email", label: "Representative email", inputType: "email", half: true },
      { key: "rep_position", label: "Job / company position", inputType: "text" },
      { key: "rep_phone", label: "Phone number", inputType: "tel", half: true },
      {
        key: "entity_type",
        label: "Business type",
        hint: "Exactly as shown on your IRS CP575 notice",
        inputType: "choice",
        options: [
          "LLC",
          "Sole Proprietorship",
          "Partnership",
          "Co-operative",
          "Corporation",
          "Non-profit",
        ],
        section: "Business information (from your CP575 form)",
      },
      {
        key: "industry",
        label: "Business industry",
        hint: "Industry category from your CP575 or business registration",
        inputType: "text",
      },
      {
        key: "ein",
        label: "EIN number",
        placeholder: "XX-XXXXXXX",
        inputType: "text",
        format: "ein",
      },
      {
        key: "website",
        label: "Business website",
        hint: "Carriers check that it shows the same business name",
        inputType: "url",
      },
      {
        key: "entity_scope",
        label: "Do all your locations operate under this legal entity?",
        hint: "A location owned by a different LLC needs its own registration",
        inputType: "choice",
        options: ["Yes, all of them", "No, some use a different legal entity", NOT_SURE],
      },
    ],
    covers: [
      "a2p registration",
      "a2p details",
      "10dlc",
      "sms registration",
      "legal business name",
      "legal entity",
      "ein",
      "opt-in",
      "consent",
      "sample message",
      "sms volume",
      "authorized representative",
    ],
  },
  "a2p.dba_confirmed": {
    why: "Carriers reject registrations when the brand name in messages doesn't match the legal name.",
    covers: ["brand name", "dba", "legal name"],
    minutes: 1,
    fields: [
      { key: "brand_name", label: "Name customers know you by", inputType: "text" },
      { key: "legal_name", label: "Legal business name", inputType: "text" },
    ],
  },
  "a2p.policy_pages_live": {
    why: "A2P registration requires a live Privacy Policy and Terms page on your domain.",
    covers: ["privacy policy", "terms", "privacy page"],
    minutes: 2,
    fields: [
      { key: "privacy_url", label: "Privacy Policy URL", inputType: "url" },
      { key: "terms_url", label: "Terms & Conditions URL", inputType: "url" },
    ],
  },
  "voice.numbers": {
    why: "The AI answers on one line and hands off to a human on another. They must be different or calls loop.",
    minutes: 2,
    fields: [
      {
        key: "lines",
        label: "Phone lines per location",
        inputType: "group",
        itemLabel: "Location",
        subfields: [
          {
            key: "location",
            label: "Location name",
            inputType: "text",
            placeholder: "e.g. Scarsdale",
          },
          {
            key: "ai_number",
            label: "Number the AI will answer",
            hint: "Leave empty if DABR is getting you a new number",
            inputType: "tel",
            optional: true,
          },
          {
            key: "number_setup",
            label: "How will calls reach the AI?",
            inputType: "choice",
            options: [
              "Forward our existing number to the AI",
              "Move (port) our existing number to GoHighLevel",
              "Use a brand-new number from DABR",
              NOT_SURE,
            ],
          },
          {
            key: "carrier",
            label: "Phone company for this number",
            inputType: "text",
            placeholder: "e.g. Ooma, Comcast Business, RingCentral",
            optional: true,
          },
          { key: "fallback_number", label: "Human fallback number", inputType: "tel" },
          {
            key: "fallback_forwards",
            label: "Does the fallback number forward back to the AI line when nobody answers?",
            inputType: "choice",
            options: ["No", "Yes", NOT_SURE],
          },
        ],
      },
    ],
    covers: [
      "ai phone number",
      "fallback number",
      "phone provider",
      "carrier",
      "forwarding",
      "porting",
      "loop prevention",
      "handoff",
    ],
  },
  "voice.telecom_access": {
    why: "We need delegated access to your phone provider to route calls to the AI.",
    minutes: 5,
    steps: [
      "Log in to your phone provider's admin portal (for every location).",
      "Add {invite} as a user or delegated admin. Never send us your password.",
      'If someone else owns the account (a previous owner, an IT company), tell us who in the notes, or use "I can\'t do this yet".',
      "Click the button below once it's done. We'll test the login ourselves.",
    ],
    covers: ["phone system access", "telecom access", "phone provider access"],
  },
  "voice.ring_order": {
    why: "Decides who gets which call and in what order, per location.",
    covers: ["ring order", "routing", "call routing"],
    minutes: 5,
    fields: [
      {
        key: "routing",
        label: "Routing per location",
        inputType: "group",
        itemLabel: "Location",
        subfields: [
          { key: "location", label: "Location name", inputType: "text" },
          {
            key: "ring_order",
            label: "Ring order",
            inputType: "textarea",
            placeholder: "e.g. AI first → front desk (ext 101) → manager mobile",
          },
        ],
      },
    ],
  },
  "voice.notifications": {
    why: "These people get a message whenever the AI takes a call or a booking.",
    covers: ["call summary", "notification", "recipients", "alerts", "who gets notified"],
    minutes: 2,
    fields: [
      {
        key: "recipients",
        label: "Who should be notified?",
        inputType: "group",
        itemLabel: "Recipient",
        subfields: [
          { key: "name", label: "Name", inputType: "text" },
          { key: "email", label: "Email", inputType: "email" },
          { key: "mobile", label: "Mobile number", inputType: "tel", optional: true },
        ],
      },
    ],
  },
  "voice.handoff_rules": { why: "Confirms when the AI passes a caller to a human.", minutes: 3 },
  "voice.script_approval": {
    why: "Your sign-off on what the AI says to callers.",
    covers: ["ai script", "script review", "call script", "approve script"],
    minutes: 5,
  },
  "biz.services": {
    why: "Your AI uses this to answer questions about what you offer. You only need to fill it in once.",
    minutes: 8,
    fields: [
      {
        key: "services",
        label: "What do you offer?",
        inputType: "group",
        itemLabel: "Service",
        subfields: [
          { key: "name", label: "Name", inputType: "text" },
          {
            key: "price",
            label: "Price or price range the AI may quote",
            inputType: "text",
            placeholder: "or 'don't quote'",
            optional: true,
          },
          { key: "description", label: "Short description", inputType: "textarea", optional: true },
          {
            key: "anything_else",
            label: "Anything else we should know",
            inputType: "textarea",
            optional: true,
          },
        ],
      },
    ],
    covers: ["services", "service list", "pricing", "price list"],
  },
  "biz.locations": {
    why: "So your AI knows where you are, when you're open and what each location offers.",
    minutes: 6,
    fields: [
      {
        key: "locations",
        label: "Your locations",
        inputType: "group",
        itemLabel: "Location",
        subfields: [
          {
            key: "location",
            label: "Location name",
            inputType: "text",
            placeholder: "e.g. Main Street",
          },
          { key: "phone", label: "Phone", inputType: "tel", optional: true },
          { key: "address", label: "Address", inputType: "text", optional: true },
          { key: "timezone", label: "Time zone", inputType: "timezone" },
          { key: "hours", label: "Opening hours", inputType: "hours" },
          {
            key: "services",
            label: "Services offered here",
            inputType: "services",
            optional: true,
          },
        ],
      },
    ],
    covers: [
      "business hours",
      "opening hours",
      "holiday",
      "time zone",
      "locations",
      "address",
      "services per location",
    ],
  },
  "biz.languages": {
    why: "Your AI can switch to the customer's language.",
    minutes: 1,
    fields: [{ key: "languages", label: "Pick every language you need", inputType: "languages" }],
    covers: ["languages", "bilingual", "spanish"],
  },
  "voice.voice_choice": {
    why: "This is how your business sounds on the phone.",
    minutes: 2,
    fields: [{ key: "voice", label: "Choose a voice", inputType: "voice" }],
    covers: ["ai voice", "voice gender", "voice style"],
  },
  "voice.after_hours": {
    why: "The AI already knows your opening hours. This tells it what to do outside them.",
    minutes: 1,
    fields: [
      {
        key: "after_hours",
        label: "When you're closed, the AI should…",
        inputType: "choice",
        options: [
          "Take a message",
          "Book an appointment",
          "Text the caller a booking link",
          "Transfer to an on-call number",
        ],
      },
    ],
    covers: ["after-hours"],
  },
  "voice.faqs": {
    why: "The AI can only answer what it has been taught. It already has your services and prices.",
    minutes: 8,
    fields: [
      {
        key: "faq_link",
        label: "Link to your FAQs / pricing page / policies",
        inputType: "url",
        optional: true,
      },
      {
        key: "faqs",
        label: "Questions callers ask most, with your answers",
        inputType: "textarea",
        placeholder:
          "Parking? Free lot behind the building.\nCan I freeze my membership? Yes, up to 2 months a year…",
      },
      {
        key: "never_say",
        label: "Anything the AI must never say or promise",
        inputType: "textarea",
        placeholder: "e.g. medical advice, discounts, guarantees",
      },
    ],
    covers: ["faq", "knowledge base", "never say", "policies"],
  },
  "chat.handoff": {
    why: "Tells the assistant when to pass a conversation to a real person.",
    minutes: 3,
    fields: [
      {
        key: "handoff_when",
        label: "When should the AI hand a conversation to your team?",
        inputType: "textarea",
        placeholder: "e.g. complaints, medical questions, anyone asking for a person, refunds",
      },
      {
        key: "handoff_to",
        label: "Who on your team should get those conversations?",
        inputType: "group",
        itemLabel: "Person",
        subfields: [
          { key: "name", label: "Name", inputType: "text" },
          { key: "email", label: "Email", inputType: "email" },
          { key: "mobile", label: "Mobile number", inputType: "tel", optional: true },
        ],
      },
    ],
    covers: ["handoff", "human takeover", "escalation"],
  },
  "chat.faqs": {
    why: "The assistant can only answer what it has been taught. It already has your services and prices.",
    minutes: 8,
    fields: [
      {
        key: "offers",
        label: "Current offers or promotions it may mention",
        inputType: "textarea",
        optional: true,
        placeholder: "e.g. $50 off your first Botox treatment, until 31 March",
      },
      {
        key: "faq_link",
        label: "Link to your FAQs / pricing page / policies",
        inputType: "url",
        optional: true,
      },
      {
        key: "faqs",
        label: "Questions customers ask most, with your answers",
        inputType: "textarea",
        placeholder: "Do you have parking? Yes, free parking behind the building.",
      },
      {
        key: "never_say",
        label: "Anything the AI must never say or promise",
        inputType: "textarea",
        placeholder: "e.g. medical advice, results guarantees, discounts we don't offer",
      },
    ],
    covers: ["faq", "offers", "promotions", "never say", "ai text assistant content"],
  },
  "voice.business_hours": {
    why: "The AI behaves differently when you're open or closed, so it needs your exact hours.",
    minutes: 4,
    fields: [
      {
        key: "hours",
        label: "Opening hours per location",
        inputType: "group",
        itemLabel: "Location",
        subfields: [
          { key: "location", label: "Location name", inputType: "text" },
          {
            key: "timezone",
            label: "Time zone",
            inputType: "text",
            placeholder: "e.g. US Central",
          },
          {
            key: "hours",
            label: "Hours",
            inputType: "textarea",
            placeholder: "Mon–Fri 5am–9pm, Sat 7am–2pm, Sun closed",
          },
        ],
      },
      {
        key: "after_hours",
        label: "When you're closed, the AI should…",
        inputType: "choice",
        options: [
          "Take a message",
          "Book an appointment",
          "Text the caller a booking link",
          "Transfer to an on-call number",
        ],
      },
      {
        key: "holidays",
        label: "Holiday closures coming up",
        inputType: "textarea",
        optional: true,
      },
    ],
    covers: ["business hours", "after-hours", "opening hours", "holiday", "time zone"],
  },
  "chat.channels": {
    why: "Switches the AI text assistant on in the right places, and only there.",
    minutes: 3,
    fields: [
      {
        key: "sms",
        label: "Reply to text messages (SMS)?",
        inputType: "choice",
        options: ["Yes", "No", NOT_SURE],
        half: true,
        section: "Where should the AI reply?",
      },
      {
        key: "web_chat",
        label: "Reply in a chat box on your website?",
        inputType: "choice",
        options: ["Yes", "No", NOT_SURE],
        half: true,
      },
      {
        key: "social",
        label: "Reply to Facebook / Instagram messages?",
        inputType: "choice",
        options: ["Yes", "No", NOT_SURE],
        half: true,
      },
      {
        key: "when",
        label: "When should it reply?",
        inputType: "choice",
        section: "How it works",
        options: [
          "Straight away, to every message",
          "Only outside business hours",
          "Only if nobody on the team replies within a few minutes",
          NOT_SURE,
        ],
      },
      {
        key: "booking",
        label: "Can it book appointments?",
        inputType: "choice",
        options: [
          "Yes, book directly into our booking system",
          "Send our booking link only",
          "No, hand booking requests to the team",
        ],
      },
    ],
    covers: [
      "chat widget",
      "web chat",
      "conversation ai",
      "chatbot",
      "instagram dm",
      "facebook messages",
    ],
  },
  "chat.knowledge_base": {
    why: "The assistant can only answer what it has been taught. This is its study material.",
    minutes: 15,
    fields: [
      {
        key: "services",
        label: "Services the AI may talk about",
        inputType: "group",
        itemLabel: "Service",
        subfields: [
          { key: "name", label: "Name", inputType: "text" },
          {
            key: "price",
            label: "Price or price range it may quote",
            inputType: "text",
            placeholder: "or 'don't quote'",
          },
        ],
      },
      {
        key: "offers",
        label: "Current offers or promotions it may mention",
        inputType: "textarea",
        optional: true,
        placeholder: "e.g. $50 off your first Botox treatment, until 31 March",
      },
      {
        key: "faq_link",
        label: "Link to your FAQs / pricing page / policies",
        inputType: "url",
        optional: true,
      },
      {
        key: "faqs",
        label: "Questions customers ask most, with your answers",
        inputType: "textarea",
        placeholder: "Do you have parking? Yes, free parking behind the building.",
      },
      {
        key: "never_say",
        label: "Anything the AI must never say or promise",
        inputType: "textarea",
        placeholder: "e.g. medical advice, results guarantees, discounts we don't offer",
      },
    ],
    covers: [
      "faq",
      "offers",
      "promotions",
      "knowledge base",
      "never say",
      "ai text assistant content",
    ],
  },
  "chat.hours_and_handoff": {
    why: "Tells the assistant when you're open and when to pass a conversation to a real person.",
    minutes: 5,
    fields: [
      {
        key: "hours",
        label: "Opening hours per location",
        inputType: "group",
        itemLabel: "Location",
        subfields: [
          { key: "location", label: "Location name", inputType: "text" },
          {
            key: "timezone",
            label: "Time zone",
            inputType: "text",
            placeholder: "e.g. US Eastern",
          },
          {
            key: "hours",
            label: "Hours",
            inputType: "textarea",
            placeholder: "Mon–Fri 9am–7pm, Sat 10am–4pm, Sun closed",
          },
        ],
      },
      {
        key: "handoff_when",
        label: "When should the AI hand a conversation to your team?",
        inputType: "textarea",
        placeholder: "e.g. complaints, medical questions, anyone asking for a person, refunds",
      },
      {
        key: "handoff_to",
        label: "Who on your team should get those conversations?",
        inputType: "group",
        itemLabel: "Person",
        subfields: [
          { key: "name", label: "Name", inputType: "text" },
          { key: "email", label: "Email", inputType: "email" },
          { key: "mobile", label: "Mobile number", inputType: "tel", optional: true },
        ],
      },
    ],
    covers: [
      "handoff",
      "human takeover",
      "escalation",
      "business hours",
      "after-hours",
      "opening hours",
    ],
  },
  "chat.reply_approval": {
    why: "Check the assistant sounds like you and gives the right answers before customers see it.",
    minutes: 5,
  },
  "voice.knowledge_base": {
    why: "The AI can only answer what it has been taught. This is its study material.",
    minutes: 15,
    fields: [
      {
        key: "services",
        label: "Services or offers the AI may talk about",
        inputType: "group",
        itemLabel: "Service",
        subfields: [
          { key: "name", label: "Name", inputType: "text" },
          {
            key: "price",
            label: "Price or price range it may quote",
            inputType: "text",
            placeholder: "or 'don't quote'",
          },
          { key: "duration", label: "Duration", inputType: "text", optional: true },
        ],
      },
      {
        key: "faq_link",
        label: "Link to your FAQs / pricing page / policies",
        inputType: "url",
        optional: true,
      },
      {
        key: "faqs",
        label: "Questions callers ask most, with your answers",
        inputType: "textarea",
        placeholder:
          "Parking? Free lot behind the building.\nCan I freeze my membership? Yes, up to 2 months a year…",
      },
      {
        key: "never_say",
        label: "Anything the AI must never say or promise",
        inputType: "textarea",
        placeholder: "e.g. medical advice, discounts, guarantees",
      },
    ],
    covers: ["faq", "pricing", "services", "knowledge base", "never say", "policies"],
  },
  "voice.transfer_rules": {
    why: "Decides who gets a caller the AI can't help, and what happens if nobody answers.",
    minutes: 5,
    fields: [
      {
        key: "rules",
        label: "When should the AI transfer, and to whom?",
        inputType: "group",
        itemLabel: "Reason",
        subfields: [
          {
            key: "reason",
            label: "Reason",
            inputType: "text",
            placeholder: "e.g. billing dispute, cancellation, injury",
          },
          { key: "to", label: "Transfer to (name + number)", inputType: "text" },
          {
            key: "no_answer",
            label: "If nobody answers",
            inputType: "choice",
            options: ["Take a message", "Text the team", "Try the next person"],
          },
        ],
      },
    ],
    covers: ["handoff", "transfer", "escalation", "human fallback rules"],
  },
  "booking.platform_identified": {
    why: "Tells us which system the AI and automations need to book into, and whether it can connect.",
    minutes: 3,
    fields: [
      {
        key: "platforms",
        label: "Booking software per location",
        hint: "We've filled in what your scope says. Check it, and add any other booking software (another location, an old system still in use) so nothing is missed. Branded app? The app store listing or your invoice names the company behind it.",
        inputType: "group",
        itemLabel: "Location",
        subfields: [
          { key: "location", label: "Location name", inputType: "text" },
          {
            key: "platform",
            label: "Booking software",
            inputType: "text",
            placeholder: "e.g. Mindbody, Glofox, Boulevard",
          },
          {
            key: "plan",
            label: "Plan / tier (from your invoice)",
            inputType: "text",
            optional: true,
          },
        ],
      },
      {
        key: "admin_name",
        label: "Who has the owner/admin login? Their name",
        inputType: "text",
        half: true,
        section: "Owner / admin login",
      },
      { key: "admin_email", label: "Their email", inputType: "email", half: true },
    ],
    covers: ["booking platform", "scheduling software", "plan tier", "booking system"],
  },
  "booking.access": {
    why: "Lets us connect bookings directly to your calendar.",
    minutes: 5,
    steps: [
      "Log in to {platform} as the owner or an admin.",
      "Add {invite} as a staff member or API user with booking permissions. Some platforms (e.g. Mindbody) also need the owner to approve an integration link we send you.",
      "Click the button below once it's done. We'll test it ourselves.",
    ],
    covers: ["booking platform access", "booking system access", "api access"],
  },
  "booking.ids": {
    why: "Needed to connect each location correctly.",
    covers: ["studio id", "location id", "site id", "business id"],
    minutes: 3,
    fields: [
      {
        key: "locations",
        label: "IDs per location",
        inputType: "group",
        itemLabel: "Location",
        subfields: [
          { key: "location", label: "Location name", inputType: "text" },
          { key: "studio_id", label: "Studio / location ID", inputType: "text" },
        ],
      },
    ],
  },
  "booking.method_confirm": {
    why: "Decides whether the AI books for the caller or texts them a link.",
    minutes: 1,
    fields: [
      {
        key: "method",
        label: "How should bookings happen?",
        inputType: "choice",
        options: ["Book directly into the calendar", "Text the caller a booking link"],
      },
    ],
  },
  "web.brand_assets": {
    covers: [
      "brand",
      "branding",
      "logo",
      "website assets",
      "brand assets",
      "photos",
      "colors",
      "fonts",
    ],
    why: "Your logo, colours, fonts and photos are the building blocks of the site.",
    minutes: 5,
    fields: [
      {
        key: "logo_link",
        label: "Link to your logo files",
        hint: "Highest resolution you have (at least 500px). Google Drive, Dropbox…",
        inputType: "url",
      },
      { key: "photos_link", label: "Link to your photos", inputType: "url" },
      {
        key: "colors",
        label: "Brand colours",
        inputType: "text",
        placeholder: "e.g. #1F2A44, #E8B04B",
        optional: true,
      },
      { key: "fonts", label: "Brand fonts", inputType: "text", optional: true },
    ],
  },
  "web.current_site_access": {
    why: "We need access to your current website to copy content, keep old links working, and take it down cleanly.",
    minutes: 5,
    steps: [
      "Log in to your website platform (WordPress, Wix, Squarespace…).",
      "Invite {invite} as an admin or contributor.",
      'If a web company manages it and you have no login, use "I can\'t do this yet" and tell us who they are.',
      "Click the button below once it's done. We'll test the login ourselves.",
    ],
  },
  "web.pages_redirects": {
    why: "So the new site has every page you need, and old links (Google, ads, bookmarks) keep working.",
    minutes: 8,
    fields: [
      {
        key: "keep_urls",
        label: "Pages on your current site that get traffic or are linked from ads",
        hint: "We'll redirect these to the new pages",
        inputType: "textarea",
        placeholder: "https://yoursite.com/water-heaters\nhttps://yoursite.com/coupons",
        optional: true,
      },
      {
        key: "tracking",
        label: "Tracking to keep or add",
        inputType: "textarea",
        placeholder: "Google Analytics ID, Tag Manager, Meta pixel, call tracking numbers…",
        optional: true,
      },
      {
        key: "references",
        label: "Websites you like (and why)",
        inputType: "textarea",
        optional: true,
      },
      {
        key: "copy_interview",
        label: "Best times for the copywriting interview",
        inputType: "text",
      },
    ],
    covers: ["sitemap", "redirects", "tracking", "analytics", "reference sites", "copy interview"],
  },
  "web.copy_approval": { why: "Your sign-off on the words on your site.", minutes: 10 },
  "web.design_approval": { why: "Your sign-off on how the site looks.", minutes: 10 },
  "domain.registrar_identified": {
    why: "We need to know where your domain is managed to point it at the new site without breaking your email.",
    minutes: 3,
    fields: [
      { key: "domain", label: "Your domain", inputType: "url", placeholder: "yourbusiness.com" },
      {
        key: "registrar",
        label: "Where is it registered?",
        hint: "Search your email for an invoice or renewal notice from GoDaddy, Namecheap, Google, Squarespace…",
        inputType: "text",
        placeholder: "e.g. GoDaddy, Namecheap, or 'not sure'",
      },
      {
        key: "who_controls",
        label: "Who has the login today?",
        inputType: "choice",
        options: ["I do", "Someone on my team", "Our web company / IT person", "Nobody knows"],
      },
      {
        key: "email_provider",
        label: "Does your business email use this domain?",
        hint: "We must keep your email working when we change the domain",
        inputType: "choice",
        options: [
          "Yes, Google Workspace",
          "Yes, Microsoft 365",
          "Yes, other provider",
          "No",
          NOT_SURE,
        ],
      },
    ],
    covers: ["domain registrar", "dns", "domain access", "email provider", "mx records"],
  },
  "domain.access": {
    why: "Lets us update DNS so your domain points to the right place.",
    minutes: 5,
    steps: [
      "Log in to your domain registrar (or ask whoever manages it).",
      "Use 'delegate access' or 'add user' to invite {invite}. If they won't share access, they can add the DNS records we send them instead.",
      "If the domain is registered in someone else's name, ask them to move it into an account you own. It's your business's address.",
      "Click the button below once it's done. We'll test it ourselves.",
    ],
  },
  "ghl.subaccount_access": {
    why: "Everything we build lives in your GoHighLevel sub-account.",
    covers: [
      "ghl access",
      "sub-account access",
      "subaccount access",
      "gohighlevel access",
      "gohighlevel sub-account",
      "highlevel access",
    ],
    minutes: 3,
    steps: [
      "Open your GoHighLevel sub-account settings → My Staff.",
      "Add {invite} as an admin user.",
      "Don't have GoHighLevel yet? Use \"I can't do this yet\" and tell us. We may be setting it up for you.",
      "Click the button below once it's done.",
    ],
  },
  "ghl.subaccount_transfer": {
    why: "Your GoHighLevel account sits under your previous agency. It has to move to DABR's agency before we can rebuild it.",
    minutes: 10,
    steps: [
      "Email your previous agency and ask them to transfer the sub-account to DABR (they start it under Agency → Sub-accounts → Transfer). We can send you the wording.",
      "Ask them to remove their own users from the sub-account once it has moved.",
      "If they won't cooperate, use \"I can't do this yet\". We'll export your data and rebuild in a fresh sub-account instead.",
      "Click the button below once they've confirmed the transfer.",
    ],
  },
  "ghl.pipelines": {
    why: "Pipelines are how you'll track every lead from first contact to paying customer. We build them exactly as you work.",
    minutes: 6,
    fields: [
      {
        key: "pipelines",
        label: "Your pipelines",
        hint: "One pipeline per type of job you track (e.g. service calls, installs). List the stages a lead moves through, in order.",
        inputType: "group",
        itemLabel: "Pipeline",
        subfields: [
          { key: "name", label: "Pipeline name", inputType: "text" },
          {
            key: "stages",
            label: "Stages, in order",
            inputType: "textarea",
            placeholder: "New → Contacted → Booked → Won / Lost",
          },
          { key: "owner", label: "Who works these leads?", inputType: "text" },
        ],
      },
    ],
    covers: ["pipeline", "stages", "opportunity"],
  },
  "ghl.team_users": {
    why: "Each person who works in GoHighLevel needs their own login and the right permissions.",
    minutes: 3,
    fields: [
      {
        key: "users",
        label: "Who needs a GoHighLevel login?",
        inputType: "group",
        itemLabel: "Person",
        subfields: [
          { key: "name", label: "Name", inputType: "text" },
          { key: "email", label: "Email", inputType: "email" },
          { key: "phone", label: "Mobile (for lead alerts)", inputType: "tel", optional: true },
          {
            key: "role",
            label: "Access",
            inputType: "choice",
            options: ["Admin (everything)", "User (only their leads)", "Calendar only"],
          },
        ],
      },
    ],
    covers: ["team members", "users", "logins", "staff", "lead assignment", "assigned to"],
  },
  "ghl.email_domain": {
    why: "Emails sent from GoHighLevel land in spam unless they're sent from your own domain with the right DNS records.",
    minutes: 3,
    fields: [
      {
        key: "from_email",
        label: "Which address should emails come from?",
        inputType: "email",
        placeholder: "e.g. hello@yourbusiness.com",
      },
      {
        key: "dns_manager",
        label: "Who can add DNS records to that domain?",
        inputType: "choice",
        options: ["I can (I'll give DABR access)", "Our web company / IT person", "Nobody knows"],
      },
      {
        key: "dns_contact",
        label: "Their name and email (if someone else)",
        inputType: "text",
        optional: true,
      },
    ],
    covers: ["sending domain", "email domain", "spf", "dkim", "dmarc", "dns access for email"],
  },
  "ghl.forms": {
    why: "Every form needs the right fields, a consent checkbox, and a clear place for the lead to go.",
    minutes: 5,
    fields: [
      {
        key: "forms",
        label: "Forms we're building",
        inputType: "group",
        itemLabel: "Form",
        subfields: [
          { key: "name", label: "Form name", inputType: "text", placeholder: "e.g. Quote request" },
          {
            key: "fields",
            label: "Fields you need",
            inputType: "textarea",
            placeholder: "Name, phone, email, service needed, address…",
          },
          { key: "goes_to", label: "Who gets notified / where does it go?", inputType: "text" },
        ],
      },
    ],
    covers: ["form", "form fields", "lead capture form", "emergency form"],
  },
  "payments.connect": {
    why: "Taking payments in GoHighLevel needs your payment account connected by its owner.",
    minutes: 5,
    steps: [
      "Find out who owns the payment account (often the owner or bookkeeper).",
      "In GoHighLevel, they open Payments → Integrations and connect the account themselves. We'll send a link and walk them through it.",
      "Never send us card or bank details.",
      "Click the button below once it's connected.",
    ],
    covers: ["stripe", "payment account", "payments integration"],
  },
  "payments.setup": {
    why: "Defines exactly what people pay for, so invoices, deposits and refunds work from day one.",
    minutes: 5,
    fields: [
      {
        key: "products",
        label: "What will customers pay for?",
        inputType: "group",
        itemLabel: "Product / deposit",
        subfields: [
          {
            key: "name",
            label: "Name",
            inputType: "text",
            placeholder: "e.g. Water heater install deposit",
          },
          { key: "price", label: "Price", inputType: "text" },
        ],
      },
      { key: "refund_policy", label: "Refund / cancellation policy", inputType: "textarea" },
      {
        key: "tax",
        label: "Do you charge sales tax on these?",
        inputType: "choice",
        options: ["Yes", "No", NOT_SURE],
      },
    ],
    covers: ["deposit", "products", "prices", "refund", "invoice"],
  },
  "ghl.lead_sources": {
    why: "So every lead lands in the right pipeline.",
    covers: ["lead source", "where leads come from"],
    minutes: 3,
    fields: [
      {
        key: "sources",
        label: "Where do your leads come from?",
        inputType: "group",
        itemLabel: "Lead source",
        subfields: [
          {
            key: "source",
            label: "Source",
            inputType: "text",
            placeholder: "e.g. Website form, Facebook ads, phone",
          },
          { key: "link", label: "Link to the form or page", inputType: "url", optional: true },
        ],
      },
    ],
  },
  "ghl.calendars_needed": {
    why: "Each calendar needs its own setup and reminders.",
    minutes: 2,
    fields: [
      {
        key: "calendars",
        label: "Which calendars do you need?",
        inputType: "group",
        itemLabel: "Calendar",
        subfields: [
          {
            key: "name",
            label: "Calendar name",
            inputType: "text",
            placeholder: "e.g. Free consultation",
          },
          { key: "owner", label: "Who is booked on it?", inputType: "text" },
          {
            key: "assignment",
            label: "If several people: how are bookings shared?",
            inputType: "choice",
            options: [
              "Just one person",
              "Round robin (spread evenly)",
              "Customer picks the person",
            ],
          },
          {
            key: "duration",
            label: "Appointment length",
            inputType: "text",
            placeholder: "e.g. 30 minutes",
          },
          {
            key: "availability",
            label: "Bookable hours",
            inputType: "text",
            placeholder: "e.g. Mon–Sat 8am–4pm, 15 min gap between bookings",
          },
          {
            key: "where",
            label: "Where does it happen?",
            inputType: "choice",
            options: ["At the business", "At the customer's address", "Phone / video call"],
          },
        ],
      },
    ],
    covers: [
      "calendar",
      "calendar id",
      "appointment type",
      "availability",
      "round robin",
      "booking calendar",
    ],
  },
  "ghl.review_funnel_decision": {
    why: "A review funnel asks happy customers for Google reviews automatically.",
    minutes: 1,
    fields: [
      {
        key: "review_funnel",
        label: "Do you want a review funnel?",
        inputType: "choice",
        options: YES_NO,
      },
    ],
  },
  "ghl.google_review_link": {
    why: "Where we send happy customers to leave a review.",
    minutes: 1,
    fields: [{ key: "review_link", label: "Google review link", inputType: "url" }],
  },
  "ghl.meta_access": {
    why: "Needed to connect Facebook / Instagram lead ads and tracking.",
    minutes: 5,
    steps: [
      "Open Meta Business Settings → Partners.",
      "Add DABR as a partner with access to your ad account and page.",
      "Click the button below once it's done.",
    ],
  },
  "ghl.booking_access": {
    why: "Lets us connect GoHighLevel to the other system you use (the one in your scope we sync with), so data flows automatically.",
    minutes: 5,
    steps: [
      "Log in to that system (e.g. your field-service, CRM or booking software) as the owner or an admin.",
      "Add {invite} as a user with admin or integration permissions. Never send us your password.",
      "If it uses API keys, don't paste one here: tell us in the notes and we'll send a secure way to share it.",
      "Click the button below once it's done. We'll test it ourselves.",
    ],
  },
  "ghl.integration_spec": {
    why: "Defines what data moves between your systems and GoHighLevel.",
    minutes: 10,
    covers: ["integration", "api", "webhook", "sync", "zapier"],
    fields: [
      { key: "source_system", label: "System to connect", inputType: "text" },
      {
        key: "plan",
        label: "Your plan / tier in that system",
        hint: "Many systems only allow integrations on higher plans. Check your invoice.",
        inputType: "text",
      },
      {
        key: "admin_contact",
        label: "Who can turn on integrations or create an API key there?",
        hint: "We'll ask them to add DABR or to share a key through a secure link, never in this form",
        inputType: "text",
        placeholder: "Name and email",
      },
      {
        key: "data",
        label: "Which data should sync?",
        inputType: "group",
        itemLabel: "Data item",
        subfields: [
          { key: "item", label: "Data", inputType: "text", placeholder: "e.g. new bookings" },
          {
            key: "direction",
            label: "Direction",
            inputType: "choice",
            options: ["Into GoHighLevel", "Out of GoHighLevel", "Both ways"],
          },
        ],
      },
    ],
  },
  "ghl.import_file_consent": {
    why: "Contacts without documented SMS consent must never receive texts.",
    minutes: 10,
    covers: [
      "contact import",
      "lead list",
      "lead database",
      "consent status",
      "consent verification",
      "spreadsheet",
      "export",
    ],
    fields: [
      {
        key: "lists",
        label: "Contact lists to import",
        inputType: "group",
        itemLabel: "List",
        subfields: [
          {
            key: "source",
            label: "Where it comes from",
            inputType: "text",
            placeholder: "e.g. Housecall Pro export, old spreadsheet",
          },
          {
            key: "file_link",
            label: "Link to the file (shared so we can open it)",
            inputType: "url",
          },
          { key: "rows", label: "Roughly how many contacts?", inputType: "text" },
          {
            key: "consent",
            label: "How did these people agree to texts?",
            inputType: "choice",
            options: [
              "They ticked an SMS consent box",
              "They're customers who already get texts from us",
              "Mixed / some walk-ins typed in by staff",
              "No idea",
            ],
          },
        ],
      },
      {
        key: "consent_column",
        label: "Name of the yes/no SMS consent column in the files",
        hint: "Anyone without a clear 'yes' is imported but never texted",
        inputType: "text",
      },
    ],
  },
  "ghl.suppression_rules": {
    why: "Protects people who must never be contacted.",
    minutes: 3,
    fields: [{ key: "rules", label: "Who must never be contacted?", inputType: "textarea" }],
  },
  "ghl.sequence_specs": {
    why: "Defines each automation: what starts it, what it sends, and when it stops.",
    minutes: 10,
    covers: [
      "workflow",
      "automation",
      "follow-up",
      "sequence",
      "reminder",
      "missed call text back",
    ],
    fields: [
      {
        key: "sequences",
        label: "Your automations and follow-ups",
        hint: "We've listed the ones in your scope. Correct the details.",
        inputType: "group",
        itemLabel: "Automation",
        subfields: [
          { key: "name", label: "Name", inputType: "text" },
          {
            key: "trigger",
            label: "What starts it?",
            inputType: "text",
            placeholder: "e.g. new lead from website",
          },
          { key: "timing", label: "Timing", inputType: "text", placeholder: "e.g. day 0, 2, 5" },
          {
            key: "channel",
            label: "Channel",
            inputType: "choice",
            options: ["SMS", "Email", "SMS + Email", "Internal alert only"],
          },
          {
            key: "stops_when",
            label: "Stops when…",
            inputType: "text",
            placeholder: "e.g. they reply, they book",
          },
        ],
      },
    ],
  },
  "ghl.custom_dashboard_decision": {
    why: "A custom dashboard is extra build time, so we confirm it up front.",
    minutes: 1,
    fields: [
      {
        key: "custom_dashboard",
        label: "Do you need a custom dashboard?",
        inputType: "choice",
        options: YES_NO,
      },
    ],
  },
  "ghl.copy_approval": { why: "Your sign-off on the words in each sequence.", minutes: 10 },
};

export function getRequirementContent(
  templateKey: string | null | undefined,
  custom?: {
    description?: string | null;
    fields?: RequirementField[] | null;
    type?: string | null;
  },
): RequirementContent {
  const base = (templateKey && REQUIREMENT_CONTENT[templateKey]) || { why: "" };
  // For rulebook approvals, the requirement's description is WHAT is being
  // approved (scope summary, a link to the script...), not the "why".
  const isRulebookApproval = Boolean(templateKey) && custom?.type === "approval";
  return {
    ...base,
    why: isRulebookApproval ? base.why : custom?.description || base.why,
    review: isRulebookApproval ? custom?.description || base.review : base.review,
    fields: custom?.fields && custom.fields.length > 0 ? custom.fields : base.fields,
  };
}

/** The email DABR wants clients to invite (set VITE_AGENCY_INVITE_EMAIL). */
const agencyEmail = () =>
  (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_AGENCY_INVITE_EMAIL;

export const hasInviteEmail = () => Boolean(agencyEmail()?.trim());

export function inviteEmail(): string {
  const v = agencyEmail();
  return v && v.trim() ? v.trim() : "the DABR email from your welcome message";
}

/** Fills {invite} and {platform} in access steps. */
export function fillSteps(steps: string[], vars: { platform?: string | null }): string[] {
  // Admin notes like "Boulevard (plan unknown)" or "unknown - maybe Mindbody" are not for the client.
  const clean = (vars.platform ?? "").replace(/\([^)]*\)/g, "").trim();
  const platform =
    clean && !/^(unknown|not sure|tbc|tbd)\b/i.test(clean) ? clean : "your booking system";
  return steps.map((s) =>
    s.replaceAll("{invite}", inviteEmail()).replaceAll("{platform}", platform),
  );
}

/**
 * Answers that update project facts when Mahad verifies them, so the rulebook
 * can add what they unlock (e.g. naming the booking platform adds its access step).
 */
export function factsFromAnswer(
  templateKey: string | null | undefined,
  fields: Record<string, string>,
): Array<{ fact_key: string; value: string }> {
  const out: Array<{ fact_key: string; value: string }> = [];
  const put = (fact_key: string, v: string | undefined) => {
    if (v && v.trim()) out.push({ fact_key, value: v.trim() });
  };
  switch (templateKey) {
    case "booking.platform_identified": {
      const names = parseGroup(fields.platforms)
        .map((r) => r.platform?.trim())
        .filter(Boolean);
      put(
        "booking.platform",
        names.length ? Array.from(new Set(names)).join(", ") : fields.platform,
      );
      break;
    }
    case "ghl.review_funnel_decision":
      put("ghl.review_funnel", fields.review_funnel?.toLowerCase());
      break;
    case "ghl.custom_dashboard_decision":
      put("ghl.custom_dashboard", fields.custom_dashboard?.toLowerCase());
      break;
    case "domain.registrar_identified":
      put("domain.url", fields.domain);
      put("domain.registrar", fields.registrar);
      break;
    case "a2p.registration_data":
      put("a2p.legal_name", fields.legal_name);
      put("a2p.ein_number", fields.ein);
      break;
    case "booking.method_confirm":
      put("booking.method", fields.method);
      break;
    case "voice.numbers": {
      const rows = parseGroup(fields.lines);
      const join = (k: "ai_number" | "fallback_number") =>
        rows
          .filter((r) => (r[k] ?? "").trim())
          .map((r) => (rows.length > 1 && r.location ? `${r.location}: ${r[k]}` : r[k]))
          .join("; ");
      put("voice.ai_phone_number", join("ai_number"));
      put("voice.fallback_number", join("fallback_number"));
      break;
    }
  }
  return out;
}

/** Group answers are stored as a JSON array string inside the evidence fields. */
export function parseGroup(value: string | undefined | null): Array<Record<string, string>> {
  if (!value) return [];
  try {
    const v = JSON.parse(value);
    return Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : [];
  } catch {
    return [];
  }
}

/** Hours from a form: checked by hoursSchema only when they're sent. */
export function parseHours(value: string | undefined | null): Hours | null {
  if (!value?.trim().startsWith("{")) return null;
  try {
    const h = JSON.parse(value) as Partial<Hours>;
    return h.weekly && Array.isArray(h.closures) ? (h as Hours) : null;
  } catch {
    return null;
  }
}

/** An answer in plain words. Most are shown as typed; hours are stored as JSON. */
export function displayValue(f: RequirementField | undefined, value: string): string {
  if (f?.inputType === "hours") {
    const h = parseHours(value);
    if (!h) return value;
    return [
      ...describeWeek(h.weekly),
      ...h.closures.map((c) => `Closed ${c.date}${c.note ? ` (${c.note})` : ""}`),
    ].join("\n");
  }
  if (f?.inputType === "services" || f?.inputType === "languages")
    return value.split("\n").join(", ");
  return value;
}

/** Returns an error message for one field value, or null when it's fine. */
export function validateField(f: RequirementField, raw: string): string | null {
  if (f.inputType === "group") {
    const items = parseGroup(raw);
    if (items.length === 0)
      return f.optional ? null : `Add at least one ${(f.itemLabel ?? "entry").toLowerCase()}`;
    for (let i = 0; i < items.length; i++) {
      for (const sf of f.subfields ?? []) {
        if (validateField(sf, items[i][sf.key] ?? "")) {
          return `Fill in every box for ${f.itemLabel ?? "entry"} ${i + 1}`;
        }
      }
    }
    return null;
  }
  const val = (raw ?? "").trim();
  if (f.inputType === "hours") {
    const hours = parseHours(val);
    if (!hours) return "Set your opening hours";
    const valid = hoursSchema.safeParse(hours);
    if (!valid.success) return valid.error.issues[0].message;
    return Object.values(valid.data.weekly).some((d) => d.length)
      ? null
      : "Set at least one open day";
  }
  if (!val) return f.optional ? null : "Required";
  if (f.inputType === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val))
    return "Enter a valid email";
  if (f.inputType === "tel" && val.replace(/\D/g, "").length < 7)
    return "Enter a full phone number";
  if (f.inputType === "url" && !/^(https?:\/\/)?[^\s.]+\.[^\s]{2,}/i.test(val))
    return "Enter a valid link";
  if (f.format === "ein" && !/^\d{2}-?\d{7}$/.test(val)) return "EIN is 9 digits, like 12-3456789";
  if (f.format === "zip" && !/^\d{5}(-\d{4})?$/.test(val)) return "Enter a 5-digit ZIP code";
  return null;
}
