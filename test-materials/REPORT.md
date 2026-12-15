# DABR onboarding — test run report (14 Dec 2026)

Three realistic onboardings were run end to end on localhost, playing both the admin (/admin, /board) and the client (/portal). Every test project is named **TEST - …** in the database. No real project was touched, nothing was deleted, and nothing was committed or pushed.

| Test project | Scope | Traps planted |
|---|---|---|
| TEST - IronPeak Fitness (round 1) | Gym, 2 locations: Voice AI, A2P, booking, GHL | AI number = fallback number; booking is "the gym app"; 2nd location under a different LLC; Comcast login unknown; Wix site with no privacy page; DABR creates the sub-account |
| TEST - ClearFlow Plumbing & Drain (round 1) | Home service: website, domain, GHL pipelines/workflows/calendars/forms, Housecall Pro sync, imports, Stripe | Domain held by a web company, registrar unknown; GBP on a personal Gmail; consent on imported lists unknown |
| TEST - Lumen Aesthetics (round 2, on the improved code) | Med spa: Voice AI on a new number, A2P (rejected twice before), GHL clean-up, Boulevard, deposits | Main line forwards to the AI but is also the fallback (loop); previous agency won't hand over the sub-account or Meta BM; Boulevard plan unknown; Wix pages on wix.com |

Source documents are in this folder (`01-*`, `02-*`, `03-*`). Raw round-1 notes are in `notes-run1.md`.

---

## 1. Gaps found

### GHL build: could DABR actually build from what was collected?
- **Missing build inputs.** Nothing asked for pipeline stages, team users, form fields and where each form goes, the email sending domain, the AI's business hours, its knowledge base (services and prices), or when to transfer callers. The rulebook only collected access, so the build would stall at kickoff.
- **Approvals had nothing to approve.** "Approve AI call script" and similar items showed a bare Approve button and verified automatically, so a client could approve a script that didn't exist yet.
- **Sub-account confusion.** GHL access was requested even when DABR creates the sub-account. When an old agency holds the sub-account, nothing captured that a transfer was needed.
- **Duplicate and contradictory asks.** Booking access was asked twice (`booking.access` and `ghl.booking_access`). The review funnel and custom dashboard were asked even after the scope had settled them, and the client said "yes" to unsold work.
- **Privacy/Terms dead end.** When DABR builds the website, the client was still asked to prove the pages are live, and the auto-check rejected them in a loop.
- **Imports.** Several source lists (Housecall Pro plus Jobber) couldn't be described one by one, and per-list consent wasn't captured.

### Integrations: access, credentials, booking APIs, DNS, numbers, payments
- **Credentials in plain text (severe).** AI-drafted questions asked for a WordPress username and password, a registrar password, a Google password and a Housecall Pro API secret. In the portal these would have gone into the database as plain text.
- **Booking platform invented or wrong.** "The gym app" became "Custom app with unknown backend", and Housecall Pro (an integration source) was detected as the booking platform. Access was requested at the same time as asking which platform it was.
- **Phone line loops weren't caught.** The AI number equal to the fallback was only shown as a fact "conflict". A fallback that forwards back to the AI couldn't be expressed at all. Porting and forwarding weren't distinguished.
- **Privacy check too weak.** Pages on wix.com/about passed as the client's own pages. A fake `g.page` review link passed `url_live`.
- **A2P cross-checks missing.** The portal accepted a Gmail business email, a legal name that differed from the confirmed one, "Sole Proprietorship" for an LLC, and "they call us" as opt-in, with no warning to the reviewer.
- **Multi-entity A2P.** A second LLC at one location wasn't captured.
- **DNS / domain.** Not captured: who controls the domain (owner vs web company), and whether email runs on it (MX records must be kept).
- **Payments.** No requirement existed for connecting Stripe or for products, deposits and refunds.
- **No way to say "I can't".** Access steps had no path for "the old agency has the login", so clients either lied ("granted") or stalled silently.

### Admin usability: is it clear what's happening?
- **Work lost on reload.** Any reload, including dev-server HMR, wiped the whole admin flow: extraction, edits, the 3-minute plan.
- **Junk facts.** Values like "inferred" were shown as facts. Quotes were often the document's title line. "AI found" showed the admin's own edit, not the AI's value.
- **Planner.** It ran about 3 minutes with no sign of progress. It repeated preset items (call-summary recipients, GHL access, lead import) and put every custom question at kickoff, even access questions.
- **Generate was a leap of faith.** No preview of what the client will be asked, and no explanation of what the rulebook skipped.
- **Board.** It showed a stale FAIL from an older check run next to a newer pass, and hid the client's note on access and approval items.
- **Portal.** After every submit it jumped back to the oldest rejected item. The contact step wasn't prefilled from facts the admin had already confirmed.

---

## 2. What changed

### Rulebook and content (`src/lib/rulebook-engine.ts`, `fact-catalog.ts`, `requirement-content.ts`)
- New `planRequirements()` returns included **and skipped** items, each skip with a reason:
  - decisions already settled in scope (review funnel, dashboard)
  - GHL access when the client has no sub-account (DABR creates it)
  - the duplicate `ghl.booking_access`
  - booking items when neither booking nor voice is sold
- When DABR builds the website, "Privacy/Terms live" becomes a DABR task at the Build stage instead of a client loop.
- New switches: `ghl.existing_subaccount`, `ghl.subaccount_transfer` and `payments.provider`. Unknown and placeholder values ("inferred", "n/a", "not sure") no longer count as present.
- Client content added or reworked:
  - **phone lines:** forward / port / new number, carrier, and "does the fallback forward back to the AI?"
  - **A2P:** website, entity scope (other LLCs?), two sample messages, opt-in method, monthly volume
  - **booking:** platform and plan per location, plus who holds the admin login
  - **domain:** who controls it, and email on the domain
  - **calendars:** assignment, hours, where
  - **imports:** a list per source, each with its own consent
  - **automations:** channel and stop conditions
  - **new content for 11 new templates** (see migration 002)
- Access steps include the DABR invite email (`VITE_AGENCY_INVITE_EMAIL`) and the platform name. Admin notes like "(plan unknown)" are stripped before the client sees them.
- Approvals show a "What you're approving" box. Scope, fees and change policy have standard text. The scope summary is built from the modules, the planner's deliverables and confirmed facts.

### Extraction and planning (`src/server/extract.ts`, `question-planner.ts`)
- Placeholder values are dropped. A quote is kept only if it really appears in the document and isn't the title line.
- The prompt only detects modules that are actually sold, only extracts voice facts when voice is in scope, and never asks for secrets.
- **Secret fields are stripped** from AI questions: password, PIN, API key/secret, token, 2FA, and the username that goes with them. A question left with nothing to ask becomes a delegated-access request ("add DABR as a user; we'll send a secure way to share a key if needed").
- The planner dedupes against each preset's `covers` keywords and moves access, API and entity questions to Access & compliance.

### Checks and review (`src/server/auto-checks.ts`, `checks.ts`, `src/lib/review-hints.ts`)
- The line check fails when the AI and fallback numbers match **or** the fallback forwards back to the AI. It passes for a new number with a separate fallback.
- The privacy check requires the words privacy/terms on the pages and the client's own domain. The review-link check rejects non-Google links and warns on Google links that aren't review links.
- **Review hints** on every board and project card flag:
  - A2P legal name or EIN that differ from confirmed facts
  - a free email domain
  - LLC/PLLC registered as a Sole Proprietorship
  - weak opt-in
  - a second legal entity
  - sample messages without STOP
  - fallback loops and porting
  - an unnamed booking app, or several booking systems
  - unsold work answered "yes"
  - mixed import consent
  - a domain controlled by a web company, or email on the domain
  - notes suggesting a step isn't really done
- **On verify,** the answer's facts are saved as confirmed (for example the booking platform) and the rulebook re-runs, adding any newly unlocked requirements without removing anything.
- New `setRequirementBriefFn`: Mahad shares what to approve (a draft link plus what to check). Build approvals stay off the client's list ("We're preparing for your review") until he does.
- Fixed the stale-check bug on the board. The client's note is now always shown.

### Portal (`src/routes/portal.$projectId.tsx`)
- **"I can't do this yet"** on every non-approval step, with a required note. The board shows it as "Client is stuck and asked for help", and no checks run.
- After submitting, the portal goes to the next step instead of jumping back to the rejected one.
- Contact, A2P, brand and domain steps are prefilled from confirmed facts (titles such as "Dr." are stripped).

### Admin (`src/routes/admin.tsx`, `requirement-card.tsx`, `reason-dialog.tsx`, board/project pages)
- **The draft is saved in the browser.** A reload or dev-server restart restores the whole flow, with a "Discard and start over" option.
- A red warning when the AI and fallback numbers are the same. A warning listing placeholder facts that won't be saved.
- Rulebook switches use a stable grid. "AI found" keeps the AI's original value, and unknown values say what happens next.
- The planner shows an elapsed timer and a realistic time estimate.
- Generate previews the preset checklist by stage (client vs DABR), and afterwards lists what the rulebook left out and why.
- "Share for approval" / "Edit what to approve" on rulebook approvals. The toast lists anything a verify unlocked.

### Database (migration 002 applied 15 Dec 2026)
- `supabase/migrations/002_rulebook_gaps.sql` (idempotent, deletes nothing) adds 11 templates:
  - `voice.business_hours`, `voice.knowledge_base`, `voice.transfer_rules`
  - `ghl.subaccount_transfer`, `ghl.email_domain`, `ghl.pipelines`, `ghl.team_users`, `ghl.forms`
  - `payments.connect`, `payments.setup`
  - `web.pages_redirects`
- It also changes `ghl.subaccount_access` to `existing_subaccount!=no`. `supabase/seed.mjs` has the same changes. The seed script was **not** run.

---

## 3. Re-test results (Lumen, on the new code)

| Check | Result |
|---|---|
| Quotes are real sentences, no "inferred" facts | ✅ |
| Admin draft survives a full page reload | ✅ restored with banner |
| Planner: no password/secret questions; A2P rejection history at Access; clinical fallback "must not loop to AI" | ✅ (8 questions, ~2.5 min, timer shown) |
| Generate preview and "left out on purpose" list | ✅ (42 requirements; review-funnel decision skipped as already confirmed) |
| Scope summary approval shows deliverables + facts | ✅ |
| Fallback "forwards back to the AI" → auto-sent back; portal moved on to the next step | ✅ |
| Fixed line (manager's mobile, doesn't forward) → verified | ✅ |
| "I can't do this yet" on phone provider, GHL access, privacy pages → shown as stuck on board | ✅ |
| Privacy pages on wix.com → rejected with a clear client message | ✅ |
| A2P hints: Gmail, verbal opt-in, no STOP | ✅ (PLLC + Sole Prop was missed; fixed and unit-tested afterwards) |
| Custom dashboard "yes" → board warns it's not in scope → waived as change request | ✅ |
| Verify booking platform → `booking.platform` fact updated from client answer | ✅ |
| Share for approval on "Approve AI call script" | ✅ |
| Booking access steps name the platform | ✅ (admin note "(plan unknown)" leaked; fixed) |
| `tsc --noEmit` | ✅ clean |
| Logic checks (16: rulebook skips, line loops, hints, secret stripping, quote checks) | ✅ all pass |

### Round 3 (15 Dec 2026, after migration 002)

**ClearFlow** was re-run end to end as `TEST - ClearFlow Plumbing & Drain (round 2)`. **IronPeak** was re-run on the admin side only: extraction and review warnings, no checklist generated.

| Check | Result |
|---|---|
| New templates reach the portal: email sending domain, connect payment account, pipelines, team users, forms, pages/redirects | ✅ all render, validate and submit (bad email inside a list caught) |
| GHL access not asked when DABR creates the sub-account (new DB condition) | ✅ |
| Website module: Privacy/Terms is a DABR task, not a client loop | ✅ |
| Housecall Pro no longer taken as the booking platform | ✅ |
| Integration + import lists extracted | ❌ first run → prompt fixed → ✅ |
| AI copied the prompt's own example into the EIN ("unknown - possibly Mindbody or Glofox"); bare "unknown" kept as a value | ❌ → fixed: uncertain values are kept only if every name in them is in the document |
| Invented fact key "payments.fees" | ❌ → fixed: mapped to `core.fees` |
| Planner repeated A2P registration and asked for Privacy/Terms URLs DABR is building | ❌ → fixed: keyword dedupe also covers DABR-side items; repeats removed went from 6 to 8 |
| Access questions from the planner left at Kickoff | ❌ → fixed: anything asking for access goes to Access & compliance |
| Portal order: "access to registrar" before "which registrar"; core steps last | ❌ → fixed: core → questions → files → access, grouped by feature |
| "Delegated access to booking system" for Housecall Pro (not a booking tool) | ❌ → fixed: titled "Delegated access to Housecall Pro (for the GHL sync)" for new projects |
| Stuck steps shown under "We're reviewing" | ❌ → fixed: separate "We're helping you with" group |
| Hints: A2P name differs, Gmail, domain held by web company, keep MX, mixed consent | ✅ |
| Hints missed: "customers who already get texts" as consent; LLC registered as Sole Prop without LLC in the name | ❌ → both added |
| Pipeline step said "we've started from your scope" over empty boxes | ❌ → hint reworded |
| IronPeak: second LLC (RR Strength Holdings) captured | ❌ → new `a2p.other_entities` fact + admin warning → ✅ |
| IronPeak: fallback extracted as the words "main line" (no number to compare) | ❌ → new warning for a fallback described as main line / front desk → ✅ |
| Logic checks | ✅ 24/24 |

---

## 4. Still open

1. ~~Run migration 002~~: **done** (applied in Supabase, 15 Dec 2026). New projects now get the 11 new templates; projects created before it keep their old checklist.
2. **Secure credential channel.** Some integrations really need an API key (Housecall Pro, Boulevard partner access, Stripe restricted keys). The portal now refuses to collect them, but there's no secure alternative yet (for example a one-time secret link or a password-manager share).
3. **File uploads.** "Upload" questions (A2P rejection emails, logos, CSVs) are still text boxes, so clients paste links or nothing.
4. **Multi-entity A2P.** Now extracted and flagged on the review step and the board, but the rulebook doesn't create a second brand registration automatically.
5. **Stuck items.** The client now sees "We're helping you with". Still missing: a notification to Mahad (email or Slack) when a client gets stuck.
6. **Reminders and due dates.** `due_days` isn't used for nudges yet.
7. **Planner speed.** It takes 2–3 minutes with research on. It could run in the background straight after extraction.
8. **Fact sync coverage.** Booking platform, decisions, domain, A2P legal name/EIN and phone numbers now update facts on verify. Sub-account status and payments are not covered yet.
9. **HIPAA.** There's now a warning on the review step for healthcare clients. There's no rulebook item yet (for example "Client acknowledges: no health details in SMS or AI calls").
10. **Login, client invites and account creation.** Planned for later, deliberately not part of this pass. Until then the portal and admin are open to anyone with the URL.
11. **Agency invite email (`VITE_AGENCY_INVITE_EMAIL`).** Deferred by Mahad. Until it's set, access steps say "the DABR email from your welcome message".
12. **Older projects keep their old checklist.** The integration-access title and the new templates only apply to projects generated after this run. Older projects aren't changed.
13. **AI output varies run to run.** Two IronPeak extractions gave the fallback once as a number and once as "main line". The review-step warnings catch both, but the admin should still read the facts.
14. **ESLint.** The config imports `eslint-plugin-prettier`, which isn't installed, so `npx eslint` fails. This predates these changes. Files were formatted with Prettier.

## 5. Test data in the database
- `TEST - IronPeak Fitness`
- `TEST - ClearFlow Plumbing & Drain`
- `TEST - Lumen Aesthetics`
- `TEST - ClearFlow Plumbing & Drain (round 2)`

Delete them from the dashboard whenever you like. They contain only fictional data (example.com and .example domains, 555 numbers).

---

## 6. Branding and question assistant (16 Dec 2026)

**Branding, matched to withdabr.com** (`src/styles/app.css`, `app-shell.tsx`, `ui/button|input|textarea|select.tsx`, `__root.tsx`):
- **Colors:** violet `#8B3DFF` primary (hover `#7A2AF0`), lavender surfaces (`#FAF7FF` page, `#F5F0FF` soft) and borders (`#ECE6F7`), deep violet `#43007F` for text on lavender. These are the site's own design tokens.
- **Type:** Inter for UI; Instrument Serif italic in violet for accent words ("Client *onboarding.*", "You're all *caught up.*"), as in the site's headlines.
- **Shapes:** pill buttons, 16px cards with lavender borders and almost no shadow.
- **Layout:** a light sidebar like the site's white header, with the real DABR wordmark and an "Onboarding" tag.
- **Logo:** loaded from the site's CDN. If it fails to load, the app shows a text "dabr". To host it with the app, save the PNG as `public/dabr-logo.png` and change `DABR_LOGO_URL` in `src/components/app/app-shell.tsx`.

**Question assistant** (admin → Client questions):
- **Conversation:** it remembers the chat (last 12 turns, kept with the draft through reloads) and sees the full questions, not just their titles.
- **Discusses first:** it answers, recommends and asks clarifying questions without changing anything.
- **Proposes changes:** adding, editing (now possible) and removing questions arrive as a proposal card. Each item can be expanded to see the exact fields. Apply / Discuss / Not now. A newer proposal replaces a pending one, and nothing changes until you click Apply.
- **Planner protection:** while the planner is running, Apply waits for it so the plan can't overwrite applied changes. Questions edited through the assistant now survive a re-plan.
- **Tested:**
  1. A discussion question returned advice, no proposal, and no change.
  2. A change request produced a pending proposal, with the questions unchanged.
  3. Pushback through Discuss produced a revised proposal that replaced the first.
  4. Apply added the question (2 → 3).
- **Found while testing:** opening the questions step starts the planner automatically, and it replaces the AI draft questions about 2–3 minutes later. That's intended, but easy to miss. The assistant now shows a banner while it runs.

## 7. Question export (admin only)

- **Where:** two new buttons on each project page, **Questions** and **Questions + answers**. They open `/questions/<projectId>`, which has a toggle between the two versions.
- **Questions only:** every client question, grouped by stage, with:
  - the explanation
  - each field, with its options and hints
  - the steps for access requests
  - a blank line to write on
- **With answers:** the client's latest answer per field, including multi-location answers, plus the status, the answer time, and "Client is stuck" notes.
- **Formats:** Print / save PDF, or download a CSV.
- **Tests:** the logic is in `src/lib/questions-export.ts`, with 13/13 tests passing. It hasn't been checked in the browser with real data, because the database had 0 projects when I tested (see below).
- **Note:** between the last two sessions every project in Supabase was removed. Requirements, evidence, facts and events are empty too, while the 59 templates are intact. No code or script in this repo deletes projects.

## 8. Review facts: switches filled from the documents, real conflicts only, and the AI guide

**Problems you hit:**
- Most rulebook switches stayed empty.
- "Deliverables" showed 3 conflicts that weren't real.
- There was nobody to ask what a switch or conflict means.

**Rulebook switches** (`src/server/guide.ts` `scanSwitchesFn`, the `ReviewStep` switches panel):
- **Why they were empty:** the scope is read one piece at a time, and no single piece says something like "no review funnel".
- **Whole-document read:** after extraction, one extra AI pass reads ALL the documents together and answers every switch. Each answer has a status (found / concluded / unclear / not mentioned), a one-line reason, and the exact quote with which document it came from. Quotes are checked against the documents.
- **Suggestions, not decisions:** values come in as suggestions, shown pre-selected with dashed outlines, until you confirm them. Anything you set yourself is never overwritten.
- **Re-run:** "Fill from documents" runs the read again, including on drafts started before this change.
- **Explanations:** every switch now says in plain words what it turns on or off in the client's checklist.
- **Tested on Lumen:** 9/9 switches answered, and spot-checks against the documents were correct. Payments = none, because the transcript says "Keep it in Boulevard".

**Conflicts** (`src/lib/canonical.ts`):
- **Lists are combined:** list facts (deliverables, locations, fees, team, notifiers, imports, integrations, other entities) are merged into one list, not flagged. Each part of a long scope lists some of the items, so differences there were never disagreements.
- **Extra detail isn't a conflict:** a value that only adds detail ("Stripe" vs "Stripe (connected to GHL)") keeps the fuller version.
- **Clearer cards:** a real conflict shows both quotes and says whether it's two parts of the same document or two documents disagreeing. It has Ask AI and Dismiss buttons.
- **Old drafts:** saved drafts are cleaned up when they're reopened.
- **Tests:** 11/11 pass.

**AI guide** (`src/components/app/admin-guide.tsx`, "Ask AI" bubble bottom-right on steps 2–4):
- **What it sees:** the full scope, Q&A and transcript, plus the current modules, switches, facts and conflicts.
- **Guides first:** it explains, quotes the documents and recommends. It changes nothing on its own.
- **Proposals:** when asked, it proposes changes (set a switch or fact, resolve a conflict, add or remove a module) on a card with Apply / Discuss / Not now. Applied changes count as confirmed by you.
- **Ask AI buttons:** on every switch and conflict, plus "Explain all" for conflicts.
- **Speed:** small prompts go to Groq (replies in about 2 seconds); long documents go to Gemini.
- **Tested:**
  - A discussion turn returned advice and no change.
  - A proposal of 4 changes was applied, with all 4 confirmed.
  - A conflict was explained, then resolved through Apply.
  - The chat survives a reload. An effect-ordering bug that wiped it was fixed.

## 9. AI usage page

**What it is:** a new "AI usage" page in the sidebar (`/usage`). The server records every call to Groq and Gemini (`src/server/ai-usage.ts`), including retries, rate-limit errors (429) and timeouts. Each record has the model, the feature that made the call, and the tokens used.

**Groq:** Groq reports its remaining quota on every response, so the page shows Groq's own figures per model:
- requests left today out of the daily limit, with a bar
- tokens left this minute
- when the requests refill

"Check Groq limits now" reads them on demand, at a cost of 1 request per model. Groq's documented base limits are about 100 requests a day and 8,000 tokens a minute per model; the exact figures are on the Groq console limits page. The live check on 15 Dec showed gpt-oss-20b, the main model, with 62 of 100 left, most of it used by testing.

**Gemini:** Google doesn't give apps their remaining quota, so the page shows the app's own counts (calls, tokens and rate limits hit today) and links to AI Studio's rate-limit page for the exact limits. Daily quotas reset at midnight Pacific.

**Also on the page:**
- today's usage by feature
- the last 7 days
- recent failed calls
- a red banner when a rate limit was hit today or a Groq model has less than 15% left

**Needs Mahad:** run `supabase/migrations/003_ai_usage.sql`. It adds one new table, `ai_calls`, and changes nothing else. Without it the page only counts calls since the server last started, and shows a yellow notice saying so.

**Tested:**
- the page renders
- the live Groq check returned real limits for all 3 models
- typecheck is clean

Gemini recording uses the same code path but wasn't exercised live, because no Gemini call ran during the test.

## 10. Questions vanished when the plan finished

**What happened:** step 3 first shows draft questions from the first read of the documents. When the question plan arrives about a minute later, it replaces them, and only the planned questions and ones you added remain. Nothing said this would happen or what was dropped, and an AI question you edited while the plan ran was replaced too.

**Changes:**
- **Banner while planning:** says the list is a first draft, that the plan will refine it, and that anything left out can be restored.
- **Set-aside panel:** every draft question the plan left out goes to "Set aside from the first draft", with a reason and a Restore button. The reasons:
  - "Already asked by the checklist: …", checked by the code, not taken from the AI
  - merged into or reworded as a named question
  - already known from the documents
  - the planner's own reason for leaving it out
  Restored questions count as yours, so a re-plan keeps them.
- **Planner output:** the planner now reports what it did with every draft question (`draft_outcomes`). Title matching tolerates rewording and the AI's special hyphen characters.
- **Edits are kept:** editing an AI question marks it "Edited by you", and the plan no longer replaces it.
- **Clearer message:** when the plan arrives, a toast says how many drafts were set aside.

**Tested** on Lumen in a separate test origin, so the real draft wasn't touched:
- 8 drafts, then the plan
- a draft edited mid-plan was kept, and not listed as set aside
- 6–7 drafts were set aside, mostly as "already asked by the checklist"
- Restore worked

One limit: the planner's own explanations vary between runs. Reasons the code checks itself, the checklist matches, are reliable.

**Follow-up (same day):** the plan dropped 10 of 11 drafts for El Bella and kept only 3 questions, so the approach changed. **The plan now adds to the first-draft questions instead of replacing them.**
- **What can be set aside:** only repeats the code can check. That's a draft the preset checklist already asks ("Already asked by the checklist: …"), or one a planned question asks again ("The plan asks this as …"). The AI planner can no longer drop a draft on its own.
- **Prompt change:** the planner is told the drafts are kept, and to add what's missing.
- **Deletions stick:** a draft you delete stays deleted on re-plan, including one deleted while the plan runs.
- **Chips:** "From the documents", "Added by the plan", "Edited by you".
- **Checklist matching:** "Confirm primary contact details" now also recognises "contact information", "contact info" and "point of contact", so a "Business Contact Information" draft isn't asked twice.
- **Tested on Lumen:** 4 drafts plus 7 planned questions. 1 draft was kept; 3 drafts were set aside as checklist repeats, each naming the checklist item.
- **Quota:** Gemini returned 429 (rate limited) during web research in this test. The plan still worked, using built-in know-how instead. The AI usage page shows these errors.

### 11. AI fallback when Gemini is rate-limited
- **Gemini:** on a rate limit (429), timeout or unavailable model, it moves straight to the next of its 4 models, since each has its own quota. Before, it retried the same model and then gave up. It only retries a model on 5xx server errors.
- **Web research:** if every Gemini model fails, it now uses Groq's built-in browser search (gpt-oss-120b, then gpt-oss-20b).
- **Big jobs falling back to Groq:** the question plan, switch scan and guide send Groq a shortened copy of the input, because its free tier is about 8,000 tokens a minute. A plan made by Groq shows a warning to re-plan later for full detail.
- **Tested** with Gemini forced to fail: the plan-style call was answered by Groq using the short prompt (4s), and web research was answered by Groq browser search (4s).
- **Migration 004:** the server got "permission denied for table ai_calls". `supabase/migrations/004_ai_calls_grants.sql` grants access to the server role. The usage page says which migration is missing and checks again every 5 minutes.

### 12. "Ask AI" for clients on the portal
- **Where:** a floating "Ask AI" button on the client portal, plus a "Not sure? Ask AI to explain this step" link under each step's title. Each step has its own conversation, kept only in the client's browser.
- **What it knows:** only the step on screen, loaded on the server: title, kind, why we ask, boxes and choices, how-to steps, approval text, and any send-back reason. It can't see the scope, transcript, agency tasks or other projects.
- **What it can do:** explain only. It can't fill in or submit anything. When it can't help, it points the client to "I can't do this yet".
- **Secrets:** in testing, the AI ignored a pasted password even though the prompt forbade it. So the code now checks messages for passwords, one-time codes, card numbers and SSNs, in both the page and the server. A matching message isn't sent to the AI or saved, and the client gets a fixed warning. Tests: 16 of 16 example messages classified correctly. Chats saved by older versions are scrubbed on load.
- **Tested** on the El Bella portal in a separate test browser storage, asking questions only (no answers submitted): change-request policy explained, "what is A2P?", "where do I find my EIN?", and the password message blocked.
- **AI usage:** these calls run on Groq first (short prompts) and are logged as "client help" on the AI usage page.

### 13. Fixes from the El Bella portal walkthrough
- **A2P step:** the client now gives business details only: names, EIN, business type, address, website, authorized rep. The messaging part (use cases, sample messages, opt-in/opt-out, volume) is gone; DABR writes it. The step is renamed "Business details for text-message (A2P) registration". "Confirm brand name vs legal name" is no longer created, because the A2P step already asks both names.
- **Repeat questions:** El Bella had 15 custom questions, 6 of them repeats (2 A2P, 2 GHL access, a contact question, a duplicate Vagaro credentials question). There's now a final check at generate. Whatever added a question (first read, plan, assistant, by hand), it's left out if the checklist already asks it or another question repeats it, and the admin is told which ones. The question list shows a "Repeat: left out on generate" chip beforehand. The assistant and planner prompts now forbid repeats, and "sub-account / subaccount" are treated as the same word. Tested on El Bella's real questions: all 6 caught, the other 9 kept.
- **Same detail asked twice:** the portal pre-fills a box from an answer the client already gave in another step (same field), e.g. legal name or EIN.
- **AI text assistant module (ai_chat):** El Bella's "AI Text Assistant" was set up as Voice AI, so the client got phone-line and call-transfer steps. There's now a separate module with its own steps: where it replies, what it should know, hours and hand-off, approve replies, plus an internal test step. It triggers A2P, and its booking steps still apply. The extraction, planner and assistant prompts explain the difference, and the admin module toggles show what each module means. Tested on a made-up scope: detected ai_chat, not voice_ai. Needs **migration 005**.
- **Booking step:** the platform from the scope (e.g. Vagaro) is pre-filled, and the hint asks the client to add any other booking software. The owner/admin login is now two boxes (name, email).
- **Client "Ask AI" knows the scope:** it now gets the agreed scope summary, confirmed details and the client's step list. Tested on El Bella: "Is AI part of the scope?" answered "the AI Text Assistant is; a phone AI isn't". "Is a website redesign included?" answered no, it would be a change request.
- **Tests:** rulebook 13/13 (no voice steps for ai_chat, chat steps present, A2P without messaging and retitled, DBA step skipped, booking login split, voice projects unchanged).
- **El Bella cleanup (approved by the user):** 10 Voice AI steps and 6 repeat questions were waived, not deleted, each with its reason. The Voice AI module is off; the AI text assistant module is on, with its 5 steps added (migration 005 had been run). "Delegated access to phone provider" was kept and reworded as RingCentral access for missed-call text-back. The A2P step was renamed, and the scope summary now says "AI text assistant". A before-snapshot is in `test-materials/el-bella-before-cleanup.json`, and the change is logged in the project's events.

### 14. Client side says "Dabr Platform", never GHL
- **The rule:** clients never see GHL, GoHighLevel or HighLevel. One filter (`src/lib/client-brand.ts`) rewrites everything the portal shows:
  - step titles, descriptions and send-back reasons, applied on the server to the portal's data, so AI-written custom questions are covered too
  - built-in step text: why, steps, labels, hints, choices
  - progress labels ("GHL build-out" becomes "Dabr Platform setup")
  
  "GHL sub-account" becomes "your Dabr Platform account", and "into GHL" becomes "into the Dabr Platform". Ordinary phrases like "a high level overview" are left alone. Admin screens keep the GHL wording.
- **Client Ask AI:** its instructions call the platform the Dabr Platform. Everything it's given (step, scope, the client's question) goes through the filter first, so it never sees the vendor name, and its replies are filtered again as a backstop.
- **Tests:**
  - All 8 built-in steps that mentioned GHL come out clean.
  - On a new "TEST - Dabr branding check" project (38 steps, including a custom question that says "GHL sub-account" and "GoHighLevel"), opening all 16 to-do steps found no vendor name.
  - Ask AI, asked "Is this about GoHighLevel?" and "they call it a GHL sub-account", answered only in Dabr Platform terms.
- **Database:** while this was being done, the El Bella project disappeared from the database (all projects were gone). The cleanup scripts only updated rows, so it was removed outside this session.
