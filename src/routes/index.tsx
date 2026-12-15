import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "DABR Onboarding — Migration Test" },
      {
        name: "description",
        content:
          "Home of the DABR onboarding starter: routing, server endpoints, server-only secrets and in-browser PDF parsing.",
      },
      { property: "og:title", content: "DABR Onboarding — Migration Test" },
      {
        property: "og:description",
        content:
          "Home of the DABR onboarding starter: routing, server endpoints, server-only secrets and in-browser PDF parsing.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

const CHECKS = [
  {
    title: "Deep-linked route",
    body: "The portal page reads its projectId from the URL path, so a hard refresh or a pasted link resolves.",
    href: "/portal/abc123",
    cta: "Open /portal/abc123",
  },
  {
    title: "Server endpoint",
    body: "A server route reads a server-only secret, calls an external HTTPS API and can hold a request open.",
    href: "/api/health",
    cta: "Open /api/health",
  },
  {
    title: "Browser PDF parsing",
    body: "pdfjs-dist runs in the browser with its own web worker and reports the page count of a chosen PDF.",
    href: "/admin",
    cta: "Open /admin",
  },
];

const STACK = [
  ["Framework", "TanStack Start (SSR + server functions/routes)"],
  ["UI", "React 19 + TypeScript, @/ alias for src"],
  ["Styling", "Tailwind CSS v4 with semantic tokens"],
  ["Server", "Nitro build targeting Cloudflare Workers"],
];

function Index() {
  return (
    <div className="space-y-10">
      <section className="max-w-2xl">
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
          Starter · pre-migration
        </p>
        <h1 className="mt-3 text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
          A small app that proves the platform can host the big one.
        </h1>
        <p className="mt-4 text-base leading-relaxed text-muted-foreground">
          Three routes, one server endpoint, one browser-side PDF reader. Everything here exists to
          answer a single question: will the existing DABR app run on this stack unchanged?
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          <Link
            to="/admin"
            className="inline-flex items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try the PDF reader
          </Link>
          {/* Plain anchor on purpose: a full page load is what we are testing. */}
          <a
            href="/portal/abc123"
            className="inline-flex items-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Open a project
          </a>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        {CHECKS.map((check, index) => (
          <article
            key={check.title}
            className="flex flex-col rounded-lg border border-border bg-card p-5 text-card-foreground"
          >
            <span className="font-mono text-[11px] text-muted-foreground">
              {String(index + 1).padStart(2, "0")}
            </span>
            <h2 className="mt-2 text-sm font-semibold tracking-tight">{check.title}</h2>
            <p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">
              {check.body}
            </p>
            <a
              href={check.href}
              className="mt-4 font-mono text-[11px] uppercase tracking-widest text-foreground underline decoration-border underline-offset-4 transition-colors hover:decoration-foreground"
            >
              {check.cta}
            </a>
          </article>
        ))}
      </section>

      <section className="rounded-lg border border-border bg-secondary/60 p-5">
        <h2 className="font-mono text-[11px] uppercase tracking-widest text-muted-foreground">
          Stack
        </h2>
        <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          {STACK.map(([term, value]) => (
            <div key={term} className="flex gap-2">
              <dt className="w-24 shrink-0 text-muted-foreground">{term}</dt>
              <dd className="text-foreground">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
