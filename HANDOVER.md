# DABR Onboarding Platform — Project Handover Document

**Last Updated:** December 2026
**Local Path:** `C:\Users\HP\.gemini\antigravity\scratch\dabr-onboarding`
**GitHub Repo:** `https://github.com/syedmahad16/velocity-onboard.git` (branch `main`, latest commit `ac57f70`)
**Deployment Target:** GHL AI Studio / Cloudflare Workers (`@cloudflare/vite-plugin`)

---

## 1. What This Project Is

An AI-assisted **client onboarding platform** for **DABR** (an AI & GoHighLevel automation agency). It replaces an unverified ~150-field intake form with a strict, rule-driven workflow:

> **AI proposes → Human (Mahad) confirms → Rulebook generates requirements → Verification & Feature-Scoped Gates enforce readiness.**

### Core Principles
1. **No silent misses:** Every requirement is `verified`, `waived` (with reason + named person), or visibly blocking.
2. **"Client said they did it" never counts as verified:** Access requires Mahad's login test; URLs require HTTP 200 checks; AI/fallback phone numbers must differ (`same_number`).
3. **Feature-scoped gating:** 5 gates (`access_compliance` → `kickoff` → `build` → `testing` → `go_live`). A pending A2P carrier review blocks `sms` go-live, not `website` launch.
4. **Simplified party model:** 1 `client` contact per project + 1 `internal` owner (`Mahad`).
5. **Primary inputs:** **Scope of Work (SoW)** + **Pre-existing Q&A**. Fathom call transcript is **optional** (many clients close in person).

---

## 2. Tech Stack & Build Configuration

- **Framework & SSR:** TanStack Start (`@tanstack/react-start`)
- **Routing:** TanStack Router (`@tanstack/react-router`, file-based routes in `src/routes/`)
- **UI & Language:** React 19 + TypeScript (`tsc --noEmit`)
- **Bundler & Runtime Target:** Vite 8 + `@cloudflare/vite-plugin` + `wrangler` (Cloudflare Workers)
- **Styling & Components:** Tailwind CSS v4 (`@tailwindcss/vite`) + shadcn/ui (`src/components/ui/*`, `lucide-react`)
- **Database, Auth & Storage:** Supabase (Postgres + RLS + Storage + Magic-Link Auth)
- **Client-side PDF Parsing:** `pdfjs-dist` (runs in browser to avoid Edge/Worker PDF parsing issues)
- **AI Extraction:** Groq (`openai/gpt-oss-20b` → `qwen/qwen3.8-27b` → `openai/gpt-oss-120b` with `reasoning_effort: "low"`) primary, Google AI Studio (`gemini-flash-latest` / `gemini-3-flash-preview`) fallback.

### Key Config Files
- `vite.config.ts` — `cloudflare({ viteEnvironment: { name: 'ssr' } })` first, followed by `tanstackStart()`, `viteReact()`, `tailwindcss()`.
- `src/router.tsx` — exports `getRouter()` (required by TanStack Start v1.120+).
- `src/start.ts` & `src/server.ts` — TanStack Start middleware & server entry.
- `.env.example` — lists required environment variables:
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_ANON_KEY`
  - `SUPABASE_SERVICE_ROLE_KEY`
  - `GROQ_API_KEY`
  - `GEMINI_API_KEY`
  - `CEREBRAS_API_KEY` (optional)

---

## 3. Database State (Supabase)

The Supabase project is **already provisioned and seeded** in the cloud:
- **`supabase/schema.sql`** has been executed: creates 12 tables (`projects`, `parties`, `project_modules`, `fact_definitions`, `facts`, `requirement_templates`, `requirements`, `evidence`, `checks`, `verifications`, `gates`, `events`) with Row-Level Security (RLS) policies and `service_role` / `authenticated` / `anon` grants.
- **`supabase/seed.mjs`** has been executed: seeded **13 checks** (`checks`) and **48 requirement templates** (`requirement_templates`).

---

## 4. What Is Built (File Map)

### Routes (`src/routes/`)
- `src/routes/index.tsx` — Landing page with quick links to `/admin` and `/board`.
- `src/routes/admin.tsx` — **Admin Extraction & Question Review**:
  - Upload/paste SoW (PDF/TXT), Pre-existing Q&A, and optional Fathom transcript.
  - Client-side PDF extraction (`src/lib/pdf-extract.ts`) + paragraph-boundary chunking (`src/lib/chunker.ts`, max 3,500 chars, ~300-char overlap, 1,200ms inter-chunk pacing, resilient per-chunk error handling).
  - Canonical key normalization & formatting-only contradiction filtering (`src/lib/canonical.ts`).
  - **Diagnostic Report** toggle (chunk count, overlaps, raw vs merged facts, retries/errors).
  - **Proposed Client Questions** editor (edit wording, add custom questions, remove items, view structured multi-field badges) + **Admin AI Assistant** chat (`adminQuestionChatFn`).
  - **Generate Onboarding Checklist** button → creates project, saves confirmed facts, generates requirements, and links to `/portal/$projectId`.
- `src/routes/portal.$projectId.tsx` — **Client Portal**:
  - Calm "one next action at a time" view showing what the step unblocks, gate progress bar, rejection reasons, and tailored submit buttons (`access_grant`, `approval`, `file`, `text`).
- `src/routes/board.tsx` — **Admin Blocker & Verification Board**:
  - Lists all projects and open requirements grouped by gate/owner with `blocks` tags and one-click **Verify / Reject (with reason) / Waive (with reason)**.
- `src/routes/brief.$projectId.tsx` — **Build Brief**:
  - Printable build brief generated from `verified` and `waived` requirements.

### Server Functions (`src/server/`)
- `src/server/extract.ts` — `extractChunkFn` (Groq → Gemini fallback, `reasoning_effort: "low"`, 25s timeout + backoff) and `adminQuestionChatFn`.
- `src/server/projects.ts` — `createProjectAndGenerateRequirementsFn`, `getProjectPortalDataFn`, `submitRequirementFn`.
- `src/server/checks.ts` — `checkSameNumber`, `checkUrlLive`, `verifyRequirementFn` (with automatic gate advancement across `access_compliance → kickoff → build → testing → go_live`), `getAdminBoardDataFn`.

### Core Libraries & Data
- `src/lib/rulebook-engine.ts` — `resolveActiveModules`, `evaluateCondition`, `generateRequirementsFromTemplates` (e.g., `voice_ai` automatically triggers `a2p`; `website` triggers `domain`).
- `src/lib/messages.ts` — 11 message templates (Day 0/2/4/6, verified, rejected, waiting on third party, approval request, scope confirmation, import file consent, go-live).
- `src/data/checks.ts` — TypeScript definitions for all 13 V1/V1.5 checks.

---

## 5. Known Gaps & Next Steps for Continuation

1. **Persist & Render Multi-Field `proposed_questions`:**
   - Currently `admin.tsx` lets Mahad edit/add/remove `proposedQuestions` (with structured `fields` like `Legal Business Name` + `Friendly / DBA Name`), but `createProjectAndGenerateRequirementsFn` in `src/server/projects.ts` only generates requirements from `requirement_templates`.
   - **Next:** Pass `proposedQuestions` into `createProjectAndGenerateRequirementsFn` (store custom questions/fields in `requirements` or `facts`/metadata) and update `src/routes/portal.$projectId.tsx` to render **separate labeled inputs per field** instead of a single textarea.
2. **Wire Automated Checks on Client Submit:**
   - `checkSameNumber` and `checkUrlLive` exist in `src/server/checks.ts`, but `submitRequirementFn` in `src/server/projects.ts` does not yet invoke them automatically upon client submission and record rows in `verifications`.
3. **Seed `fact_definitions` (133 Facts):**
   - `supabase/seed.mjs` seeded `checks` (13) and `requirement_templates` (48). The 133 `fact_definitions` rows from the spec can be added to `seed.mjs` if enum validation in the UI is needed.
4. **Magic-Link Auth & RLS Enforcement:**
   - Server functions currently use `SUPABASE_SERVICE_ROLE_KEY`. Wire Supabase Magic-Link login for clients so RLS policies in `supabase/schema.sql` enforce per-project client isolation directly.
5. **Email Reminder Cadence (Phase 5):**
   - `src/lib/messages.ts` has all 11 templates, but an automated cron/worker (e.g., Resend/Postmark + Cloudflare Cron Trigger) is needed to send Day 0/2/4/6/8 reminders while pausing on `external_wait`.
6. **GHL AI Studio Deployment Note:**
   - Ensure the 5 env vars from `.env.example` are configured in GHL AI Studio / Cloudflare Workers secrets. If `src/components/ui/*` has any TypeScript errors locally, run `npm install` (on GHL AI Studio, `bun.lock` already includes the UI packages).

---

## 6. December 2026 update: UI redesign + fixes

**One-time step:** run `supabase/migrations/001_custom_questions.sql` in the Supabase SQL editor. Until then, custom questions from the admin page are skipped (the app warns you); everything else works.

### UI
- New design system in `src/styles/app.css` (the only stylesheet loaded; `src/styles.css` is unused and can be deleted). Inter font, indigo brand, success/warning/danger tokens.
- Admin shell with sidebar (`src/components/app/app-shell.tsx`) and shared pieces (`bits.tsx`, `requirement-card.tsx`, `reason-dialog.tsx`).
- `/` is now a dashboard (stats, every project with stage + feature progress).
- `/admin` is a 4-step flow: Sources → Review facts (modules, rulebook switches, conflicts, facts) → Client questions (editor + AI assistant) → Generate.
- `/board` is a review queue with filters (needs review, team tasks, sent back, with client, all open), shows what the client submitted and check results; send back / waive use a dialog, not `window.prompt`.
- Requests: clients use `/requests` and `/details`; staff use `/tickets`. The rules for moves are in `src/lib/tickets.ts`; the queue, slots and detail changes run in database functions (`supabase/migrations/014_tickets.sql`). `src/lib/ticket-view.ts` is the only shape of a request sent to clients: never add size, clocks or notes to it. "I can't do this yet" steps show on `/tickets` and not under "Needs review".
- Email: `/email` connects Resend. Database triggers (migration 015) put events in `email_items`; `/api/jobs` groups them, sends them and retries. Wording is in `src/lib/email-content.ts`, reminders in `src/lib/reminders.ts`. To use another email service, change `deliver()` in `src/server/email.ts`.
- Performance: staff connect a sub-account on the client page's Performance tab. `src/server/ghl.ts` reads daily counts only, `src/lib/metrics.ts` holds each number's definition. Clients see `/performance` after staff switch it on.
- New `/projects/$projectId` page: stages, per-feature readiness, requirements by stage, facts with quotes, activity log.
- `/portal/$projectId`: one step at a time with separate labelled fields per item (`src/lib/requirement-content.ts`), access instructions, approvals, "coming up" and "we're reviewing" lists, mobile-friendly.
- `/brief/$projectId`: printable brief with confirmed facts and submitted details.

### Fixes
- Rulebook switches (`website.has_current`, `ghl.*`, `booking.platform`) are now in the AI prompt (`src/lib/fact-catalog.ts`), have aliases in `canonical.ts`, and are set explicitly on the admin page. Unknown conditions now include the requirement instead of dropping it. Fact-based GHL/website templates only apply when that module was sold.
- Automated checks (`src/server/auto-checks.ts`: same_number, url_live, privacy_page_live) run on every client submission, are saved to `verifications`, and a failure sends the step back with the reason automatically.
- Gating is feature-scoped and recomputed from scratch after every change (`src/lib/domain.ts` `computeProgress`, `src/server/db.ts` `recomputeProjectGates`). Rejecting an item re-opens its gate.
- Custom questions are saved as requirements with their own fields.
- No facts are auto-confirmed. Fact `source` is the document (sow / preexisting_qa / transcript); the AI's citation is stored in `source_quote`.
- Admin AI chat has its own prompt, tolerant JSON parsing and error handling. Gemini key moved from URL to header.
- Server functions validate input with zod; reject/waive require a reason; every action is logged to `events`.
- Seed fix: `ghl.import_consent` now depends on `import_source exists`.

### Still open
- ~~Login~~ Done in Milestone 1: staff and client logins, invites, and an access check on every server function (`src/functions/guards.ts`, `src/server/auth.ts`). See `supabase/README.md` for adding staff.
- File uploads to Supabase Storage (brand assets currently use a shared-folder link).
- Reminder emails (Phase 5).
- `npm ci` needs `--legacy-peer-deps` (`@vitejs/plugin-react` 4 doesn't list Vite 8), and `npm run lint` fails because `eslint-plugin-prettier`, `globals`, `eslint-plugin-react-hooks` and `eslint-plugin-react-refresh` aren't in package.json.

## 7. Question planner (December 2026)

Client questions are now made in two passes:

1. **First read** (`src/server/extract.ts`, per document part): facts, modules and draft questions.
2. **Plan** (`src/server/question-planner.ts`, runs when you open the "Client questions" step, or with "Re-plan questions"):
   - Works out the preset checklist this project will get (rulebook + `requirement-content.ts` answer boxes).
   - Spots platforms in the scope (`src/lib/platform-playbook.ts`) and, if "Research platforms online" is ticked, asks Gemini with Google Search what the client must provide for each one.
   - Sends the whole scope (up to 60,000 characters), known facts, the preset checklist, the built-in blocker know-how, the research notes and the drafts to the AI. It lists every deliverable, walks through build/test/launch for each, and returns only what the checklist misses.
   - Removes anything that repeats the preset checklist, merges near-duplicates and sorts by stage, then "must ask" before "good to ask".
   - Each question shows "Prevents: …" (for you only) and the scope quote it came from.
   - If planning fails, the first-read drafts are shown with a warning.
   - Questions you add yourself or through the assistant are kept when you re-plan.

The planner prefers Gemini (large documents can go over Groq's free limits) and falls back to Groq. Web research needs `GEMINI_API_KEY`. To teach it about a new platform or a common blocker, add it to `platform-playbook.ts`.
