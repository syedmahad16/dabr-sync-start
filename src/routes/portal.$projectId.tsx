import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/portal/$projectId")({
  head: ({ params }) => ({
    meta: [
      { title: `Project ${params.projectId} — DABR Onboarding` },
      {
        name: "description",
        content: `Portal view for project ${params.projectId}. The id is read from the URL path, so deep links and refreshes resolve.`,
      },
      { property: "og:title", content: `Project ${params.projectId} — DABR Onboarding` },
      {
        property: "og:description",
        content: `Portal view for project ${params.projectId}. The id is read from the URL path, so deep links and refreshes resolve.`,
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PortalPage,
});

function PortalPage() {
  const { projectId } = Route.useParams();

  return (
    <div className="space-y-8">
      <div>
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
          Portal
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Project detail</h1>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
          This page was rendered from the URL path itself. Reload it, open it in a new tab, or paste
          the link anywhere — the id below comes from the route params, not from client state.
        </p>
      </div>

      <div className="rounded-lg border border-border bg-card p-6 text-card-foreground">
        <p className="font-mono text-[11px] uppercase tracking-widest text-muted-foreground">
          projectId
        </p>
        <p
          data-testid="project-id"
          className="mt-2 font-mono text-2xl font-medium tracking-tight break-all"
        >
          {projectId}
        </p>
        <p className="mt-4 text-sm text-muted-foreground">
          Resolved from <code className="font-mono text-foreground">/portal/$projectId</code>
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Link
          to="/portal/$projectId"
          params={{ projectId: "abc123" }}
          className="inline-flex items-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
        >
          Load abc123
        </Link>
        <Link
          to="/portal/$projectId"
          params={{ projectId: "proj_9f42" }}
          className="inline-flex items-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
        >
          Load proj_9f42
        </Link>
        <Link
          to="/admin"
          className="inline-flex items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          Go to admin
        </Link>
      </div>
    </div>
  );
}
