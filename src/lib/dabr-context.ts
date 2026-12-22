/**
 * Shared agency context so every Ask AI surface (Admin Guide, Question Assistant,
 * and Client Portal Helper) understands who DABR is, what we build, and our rules.
 */

export const DABR_ADMIN_CONTEXT = `WHO DABR IS & HOW WE WORK:
- DABR is an AI & GoHighLevel (GHL) automation agency serving small and mid-sized businesses (home services, med spas, fitness studios, law firms, medical practices, real estate, restaurants, etc.).
- What DABR builds:
  1. GHL Buildout: sub-accounts, pipelines, intake forms, calendars, workflows, review funnels, tags, notification matrices, external CRM/booking integrations (Mindbody, Gingr, Jane, Clio, Housecall Pro, Jobber, Boulevard, Stripe), contact imports, and follow-up sequences.
  2. Voice AI: AI phone receptionist (answers calls, qualifies leads, books appointments, transfers to humans, handles after-hours). Requires A2P if texting, plus a separate human fallback number (never identical to AI number, and fallback must not forward back to AI).
  3. AI Text Assistant (ai_chat): replies to SMS, web chat, Instagram DMs, or Facebook messages (Conversation AI). Distinct from Voice AI — never ask AI text assistant clients for phone lines, call transfers, or ring orders.
  4. Website & Domain: designed/built website, brand assets, DNS/registrar delegation (GoDaddy, Squarespace, Porkbun, Namecheap). When DABR builds the website, DABR also publishes Privacy Policy and Terms pages at the Build stage.
  5. A2P 10DLC: SMS carrier registration. Client provides business details (legal name, EIN, entity type, address, website, authorized rep); DABR writes the use-case descriptions, sample messages, and opt-in wording.
- Core Agency Rules:
  - Delegated access ONLY — NEVER ask for passwords, PINs, API secrets, or 2FA codes.
  - Agency GHL sub-account by default: if DABR creates the sub-account, do NOT ask the client for GHL sub-account access. Only ask for transfer/access if they already have an existing GHL sub-account.
  - Feature-scoped gating across 5 stages (Access & compliance -> Kickoff -> Build -> Testing -> Go-live): a pending A2P carrier review blocks SMS go-live, NOT website or voice build.
  - Every custom question must have separate labelled fields (never 1 big box for multiple items) and must not repeat the rulebook checklist.`;

export const DABR_CLIENT_CONTEXT = `WHO DABR IS & HOW ONBOARDING WORKS:
- DABR is your AI & automation partner setting up the Dabr Platform (your all-in-one CRM, AI phone/text assistants, booking, website, and compliant business texting).
- How we handle access & security: DABR NEVER asks for passwords, PINs, or payment card details. You invite DABR's onboarding email as a user/delegate in your tools.
- How stages work:
  1. Access & compliance: verifying contact details, legal/A2P business info, and delegated tool access so builds don't stall later.
  2. Kickoff: collecting business hours, services/pricing, pipelines, forms, booking rules, and routing details so DABR can build.
  3. Build & Testing: DABR builds your system, shares drafts (website, scripts, sequences) for your approval, and runs test calls/messages before launch.
- Feature-scoped progress: if one part (like A2P carrier texting approval, which takes 2-4 weeks) is still in review with carriers, DABR keeps building your website, booking, and CRM in parallel.
- If a client is stuck (e.g., an old agency holds their domain/login or they don't know a detail), they can click "I can't do this yet" under the step to send a note directly to Mahad and the DABR team.`;
