# AI Studio notes — DABR onboarding (migration test)

Everything below was measured on **2026-12-15** in this project's preview sandbox, unless marked
`unknown`. "Verified" means it was actually exercised (curl against the dev server or Playwright
against the running preview), not inferred from docs.

---

## A. Runtime & hosting

**1. What runs the preview and the published app? Which Node version?**
Two different runtimes:

- **Preview:** a Node.js dev server — `vite dev` on port 8080, running **Node v24.22.3** (verified:
  `/api/health` reports `runtime.node = "v24.22.3"`, `platform = "linux"`). Not static-only.
- **Published:** an **edge/Cloudflare-style Worker**. The build runs Nitro with the
  `cloudflare-module` preset and `nodejs_compat: true`, so server code runs in a Workers runtime,
  not on a Node host and not as classic serverless functions.

**2. Which frameworks are supported? Which did you use and why?**
TanStack Start is the supported full-stack framework here (React 19 + TypeScript + Tailwind CSS v4,
SSR, file-based routes, server routes and `createServerFn`). Next.js, Remix/React Router, Angular,
Vue, Svelte and a hand-rolled Express server are **not** supported. This starter uses TanStack Start
because it is the template's native stack: routes are files under `src/routes`, server endpoints are
route handlers under `src/routes/api`, and the same code SSRs in the preview and builds to a Worker.

**3. Is TanStack Start (`createServerFn`) supported? Is Vite 8 supported?**
Yes to both. `@tanstack/react-start` **1.169.5** is installed and working (this starter uses a server
*route* for `/api/health`; `createServerFn` is available for app-internal RPC). Vite **8.1.5** is
installed and building; the shared config's peer range is `>=7.0.0 <9.0.0`, so Vite 8 is the
supported line.

**4. Is Cloudflare Workers tooling (wrangler, `@cloudflare/vite-plugin`) supported?**
Neither is needed and neither is present. Nitro emits the Worker bundle during `vite build`. Do
**not** add `@cloudflare/vite-plugin`, `wrangler`, or any duplicate Vite/TanStack/Tailwind plugin —
`@leadconnector/vite-tanstack-config` already includes tanstackStart, React, Tailwind, tsconfig
paths, lightningcss and Nitro, and duplicates break the build. No `wrangler.toml` is required.

**5. Install / build / output / start commands, package manager, lockfile.**
Package manager: **bun 1.4.4** (`bun.lock` is committed, `bunfig.toml` sets a 24h minimum release
age). `npm` is not even installed in the sandbox.

| Step | Command | Notes |
| --- | --- | --- |
| Install | `bun install` | uses `bun.lock` |
| Dev / preview | `bun run dev` → `vite dev` | port 8080 |
| Build | `bun run build` → `vite build` | Nitro, `cloudflare-module` preset |
| Output | `dist/client` (static assets) + `dist/server` (Worker entry) | `dist/` is git-ignored |
| Start (published) | the generated Worker entry | there is no `node server.js` step |

A lockfile is expected: keep `bun.lock` (and `bunfig.toml`) in the repo.

**6. Required files / layout, and what must not be deleted or renamed.**
Required and load-bearing:

- `package.json`, `bun.lock`, `bunfig.toml`
- `vite.config.ts` (must keep `tanstackStart.server.entry: "server"`)
- `tsconfig.json` (defines the `@/*` → `./src/*` alias)
- `src/styles.css` (Tailwind v4 entry; `@import "tailwindcss"` must stay first)
- `src/routes/__root.tsx` (app shell — must keep `<Outlet />`), `src/routes/index.tsx`
- `src/router.tsx`, `src/server.ts` (SSR error wrapper), `src/start.ts` (request middleware)
- `src/routeTree.gen.ts` — **generated**; never edit or delete it
- `.vibe/project.json` (template marker), `AGENTS.md`

Do not rename anything under `src/routes/` (the filename *is* the URL), and do not move pages into
`src/pages/` — that convention is not picked up. `AGENTS.md` also warns against force-pushing or
rewriting published history.

---

## B. Server limits

**7. Maximum request duration — did `?slow=1` succeed?**
**Yes.** `GET /api/health?slow=1` waited 90 s and returned normally: `elapsedMs: 90097`,
`slowDelayMs: 90000`, HTTP 200. So at least 90 s of wall-clock is allowed in the preview. Whether the
**published** Worker allows the same 90–120 s is `unknown` (not measured; Workers bill/limit CPU time,
and long waits behave differently there). Treat 120 s AI calls as verified-in-preview only until
tested on the published URL.

**8. Are outbound HTTPS requests allowed? What status did Groq return?**
Yes. `GET https://api.groq.com/openai/v1/models` from server code returned **HTTP 401** (expected —
no key was sent), with no DNS/proxy error. Outbound HTTPS to Supabase, Gemini and Groq should work
the same way.

**9. Request/response body size limits (~1 MB of text).**
1 MB is fine. Measured with the `POST /api/health` probe on this starter:

- 1,000,012-byte JSON body → `receivedBytes: 1000012`, HTTP 200
- 5,000,012-byte JSON body → `receivedBytes: 5000012`, HTTP 200

The exact platform ceiling is `unknown`, but it is at least 5 MB in the preview.

---

## C. Secrets & environment variables

**10. How do we add server-only secrets and public variables? Is `VITE_` exposed to the browser?**
Secrets are added through the builder's secret store (the secrets tool) — never committed to files.
Server code reads them **inside a handler** with bracket notation: `process.env["TEST_SECRET"]`
(dot access fails typecheck here, and module-scope reads are `undefined`).

- Server-only (no prefix): `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`
- Public: `VITE_SUPABASE_URL` — **yes, any `VITE_`-prefixed variable is inlined into the browser
  bundle.** Never put a service key behind `VITE_`.

Verified end to end: before the secret existed `/api/health` returned `testSecretSet: false`; after
adding `TEST_SECRET` through the builder's secret store the same endpoint returned
`testSecretSet: true` with no restart, and the response body contains no secret value (grep for the
name returns 0 matches).

**11. Are secrets available in both preview and the published app?**
Yes — the same store feeds both, and env is injected per request, so adding or updating a secret
takes effect without a republish. (Verified in the preview; the published app was not published
during this test.)

---

## D. Browser features

**12. Did the pdfjs-dist web worker work in the preview?**
**Yes.** `pdfjs-dist@6.5.438` parsed a 3-page PDF entirely in the browser using its bundled worker
(`pdf.worker.min.mjs`, served from the app origin via a Vite `?url` import). The page reported
`3 pages` and the console stayed clean. Note for the real app: import pdfjs **dynamically inside an
event handler** (or behind `<ClientOnly>`) so it never enters the SSR graph, and destroy the
`loadingTask` (not the document proxy) when done.

**13. Restrictions on localStorage, web workers, external fonts/images?**
None observed: `localStorage` read/write works, `Worker` is available, Google Fonts (Instrument Sans,
JetBrains Mono) load via `<link>` in the root head, and external images from wikimedia/google load
fine. One build-level rule: load remote fonts with `<link>` in `src/routes/__root.tsx`, **never**
`@import` a font URL in `src/styles.css` — Lightning CSS resolves `@import` from disk and the build
breaks.

---

## E. Packages & limits

**14. Are any of these unsupported?**
All supported and already installed in this template: React 19.2, Tailwind CSS v4
(`@tailwindcss/vite`), Radix UI, `@tanstack/react-query` 5, `@tanstack/react-router` 1.170, `zod` 4,
`recharts`, `sonner`, `lucide-react`, `date-fns`, `react-hook-form`, `cmdk`, `vaul`,
`embla-carousel-react`.

`@supabase/supabase-js` is **not installed in this starter** because no database/Cloud is enabled.
It is supported through the platform's Cloud integration, which generates
`@/integrations/supabase/{client,client.server,auth-middleware,types}` once Cloud is turned on —
those files do not exist before that, so don't import them yet.

**15. Repository size / file-count limits, and folders ignored by sync.**
Size and file-count limits: `unknown`. Ignored by git/sync (from `.gitignore`): `node_modules`,
`dist`, `dist-ssr`, `.output`, `.vinxi`, `.tanstack/**`, `.nitro`, `.wrangler/`, `.dev.vars`, logs,
`.DS_Store`, editor folders.

**16. When a commit is pulled from GitHub, what runs to build the new preview, and where is the log?**
A pulled commit triggers a fresh install and a production build (`vite build` → Nitro
`cloudflare-module`) followed by a preview restart. The exact pipeline steps and the full build-log
location in the builder UI are `unknown` from inside the project. What is observable here: build and
typecheck diagnostics are surfaced by the builder, and the sandbox keeps them at
`/tmp/observability/build-errors.log`.

---

## F. Results

**17. Exact versions used in this starter**

| Package | Version |
| --- | --- |
| `@tanstack/react-start` | 1.169.5 |
| `@tanstack/react-router` | 1.170.46 |
| `@tanstack/react-query` | 5.101.1 |
| React / React DOM | 19.2.0 |
| Vite | 8.1.5 |
| TypeScript | 5.8.3 |
| Tailwind CSS / `@tailwindcss/vite` | 4.2.1 |
| `pdfjs-dist` | 6.5.438 |
| Node (preview dev server) | 24.22.3 |
| bun | 1.4.4 |

**18. Preview confirmation**

Verified with Playwright against the running preview (1280×1800, headless Chromium):

- `/` — renders, nav works, no console errors.
- `/admin` — renders; uploaded a 3-page PDF and got **3 pages** from pdfjs-dist's worker.
- `/portal/abc123` — opened **directly** in a fresh page (deep link) and again after a hard reload;
  both showed `abc123` read from the route params.
- `/api/health` — HTTP 200 JSON: `testSecretSet: true` (secret present, value never returned), Groq
  status `401`, `elapsedMs`; `?slow=1` returned after 90.1 s.
- Build warnings: none observed in the preview. The one background typecheck error found during the
  build (`<Link to="/portal/abc123">` — literal paths must use `to="/portal/$projectId"` with
  `params`) was fixed and re-verified; the production build log is in
  `/tmp/observability/build-errors.log`.

**Not done on purpose:** no database, no login, no real API keys. `/api/health` is a public endpoint
and only ever reports whether `TEST_SECRET` is set — never its value.

**Git Sync:** the project (including this file) is ready to push, but connecting the GitHub repo is a
builder-side action — open **More → Git Sync** in the builder and authorize the repository. Git
commands are not available inside the sandbox, so the push itself happens from the builder.

---

## G. Follow-up

Measured on **2026-12-15** in the same preview sandbox. Same rule as above: `unknown` means it could
not be measured here.

**a. Do TypeScript type errors block the preview build or publishing?**

No — type errors are **reported, not enforced**.

- The build command is `vite build` only (`package.json` → `"build": "vite build"`). There is no
  `tsc -b` step and no typecheck plugin in `vite.config.ts`; Vite strips types without checking them.
  The same is true of `vite dev`, which serves the preview.
- Direct evidence from this project's own log: a background check failed with three `TS2322` errors
  (`[2026-12-15T16:50:02Z] background TypeScript check failed (generation 23)`), and the next entry
  is `[2026-12-15T16:52:13Z] build OK`. The build succeeded with those errors present.
- Deliberate probe: I added a temporary route containing `const wrong: number = "not a number"`,
  loaded it in the preview and it rendered normally (`probe renders: not a number`), HTTP 200, no
  console errors. The route was deleted afterwards. A type error cannot break the preview or the
  build; it only produces diagnostics.

**Is it safe to turn off `noPropertyAccessFromIndexSignature`, `noUncheckedIndexedAccess`,
`exactOptionalPropertyTypes`?** Yes. All three are type-checking-only flags: they change nothing
about emitted JavaScript, so runtime behaviour is identical with them on or off. Turning them off
only removes diagnostics. Two caveats:

- Keep the rest of `tsconfig.json` intact, especially `"paths": { "@/*": ["./src/*"] }` (the `@/`
  alias) and `"types": ["vite/client"]`.
- `noPropertyAccessFromIndexSignature` is why this starter writes `process.env["TEST_SECRET"]`
  instead of `process.env.TEST_SECRET`. Turning it off makes dot access typecheck, but the runtime
  rule is unchanged: read env **inside a handler**, never at module scope (module-scope reads are
  `undefined` in the published runtime).

**Would the builder or an AI agent "fix" type errors on its own after a sync?** The AI agent:
likely yes. The typecheck result is fed back to the agent as a diagnostic, and the agent's standing
behaviour is to resolve reported build/typecheck errors without asking first — in this project it did
exactly that (the `TS2322` errors above were fixed unprompted). So with the three flags off, expect
any remaining reported errors to still be acted on. If you want zero agent edits, land a commit that
is type-clean under your own `tsconfig.json`. The builder's own behaviour is `unknown`.

**b. Published app: wall-clock limit for a request that mostly waits on an outbound fetch (120 s)?**

`unknown`. This project was never published, so the published runtime was never exercised. What *is*
measured: in the **preview**, `GET /api/health?slow=1` held the request open for **90.1 s**
(`elapsedMs: 90097`) and returned HTTP 200, and the outbound Groq call inside the same handler
returned 401 normally — so 90 s of mostly-waiting is fine in the preview. Whether the published
runtime allows 90–120 s is unverified; the cheap way to settle it is to publish once and call
`/api/health?slow=1` on the published URL.

**c. A pulled commit replaces most of `src/` — does anything else need to happen?**

`src/routeTree.gen.ts` is regenerated automatically; nothing to do. Verified here: adding
`src/routes/probe-check.tsx` made the plugin rewrite `routeTree.gen.ts` within about a second (new
`import`, `id`, `path` and `FileRoutesByPath` entries), and deleting the file removed all of them
again. It regenerates on `vite dev` and on `vite build`, so a fresh install/build produces it with no
manual step. Never hand-edit it.

What the incoming commit must keep or bring:

- The load-bearing shell files, or the app will not boot: `src/router.tsx`, `src/routes/__root.tsx`
  (must render `<Outlet />`), `src/server.ts`, `src/start.ts`, `src/styles.css`.
- `tsconfig.json` `paths` for the `@/` alias, and `vite.config.ts` as-is — it wires the SSR entry and
  the Worker build, so a `vite.config.ts` copied from another framework will break the build.
- Every new npm dependency in `package.json` **and** `bun.lock`: the pull installs from the lockfile,
  so an imported-but-unlocked package fails with `Cannot find module`.
- Pages under `src/routes/` (not `src/pages/`), and no two files resolving to the same path.
- Secrets stay in the builder's secret store — not in `.env`, not in any committed file.

**d. Does anything on every pull overwrite or reformat our files?**

In the repo itself: no. There are no git hooks (`.git/hooks` contains only samples), no `husky`, no
`lint-staged`, and no `prepare` script — nothing runs on commit or pull. Prettier is configured
(`.prettierrc`, printWidth 100) but only runs when someone calls `bun run format`; it is not wired to
anything automatic. `routeTree.gen.ts` and `bun.lock` are listed in `.prettierignore`, so even a
manual format leaves them alone.

Two things are rewritten automatically, by design:

- `src/routeTree.gen.ts` — on every dev run and every build (see c). Treat it as generated output.
- Build artifacts: `dist/`, `.tanstack/`, `.wrangler/` — git-ignored, never committed.

Whether the builder's own pull pipeline runs a formatter or re-adds template files (`AGENTS.md`,
`.vibe/project.json`) is `unknown` from inside the project.

**Dependency added for this follow-up**

`@supabase/supabase-js@2.120.0` is now in `package.json` (`^2.120.0`) and `bun.lock`, and the preview
still builds and serves. Cloud is **not** enabled, so `@/integrations/supabase/*` still does not
exist — the app must create its own client: `createClient(import.meta.env["VITE_SUPABASE_URL"], …)`
in the browser, and a server-side client created inside a handler for anything using
`SUPABASE_SERVICE_ROLE_KEY`. Keep that key unprefixed and server-only; a `VITE_`-prefixed key is
inlined into the browser bundle.
