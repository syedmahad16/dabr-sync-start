import { createFileRoute, Link } from "@tanstack/react-router";

import { PdfPageCounter } from "@/components/PdfPageCounter";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title: "Admin — DABR Onboarding" },
      {
        name: "description",
        content:
          "Admin tools for the DABR onboarding starter, including a browser-side PDF page counter built on pdfjs-dist.",
      },
      { property: "og:title", content: "Admin — DABR Onboarding" },
      {
        property: "og:description",
        content:
          "Admin tools for the DABR onboarding starter, including a browser-side PDF page counter built on pdfjs-dist.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AdminPage,
});

function AdminPage() {
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
            Admin
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Document tools</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
            The existing app reads uploaded PDFs in the browser, so this page proves the worker-based
            parser still runs here.
          </p>
        </div>
        <Link
          to="/portal/$projectId"
          params={{ projectId: "abc123" }}
          className="inline-flex items-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
        >
          View a project
        </Link>
      </div>

      <PdfPageCounter />

      <div className="rounded-lg border border-border p-5">
        <h2 className="font-mono text-[11px] uppercase tracking-widest text-muted-foreground">
          What this checks
        </h2>
        <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
          <li>pdfjs-dist loads as a client-only dynamic import, so SSR never touches it.</li>
          <li>The bundled web worker is served from the app origin and parses the file locally.</li>
          <li>No upload endpoint, no storage, no database — nothing to clean up.</li>
        </ul>
      </div>
    </div>
  );
}
