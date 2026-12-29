import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Users } from "lucide-react";
import { AppShell, PageHeader } from "@/components/app/app-shell";
import { EmptyState, ErrorBlock, LoadingBlock, Panel } from "@/components/app/bits";
import { ClientAccessPanel } from "@/components/app/client-access";
import { Button } from "@/components/ui/button";
import { listClientsFn } from "@/functions/auth";
import { staffPage } from "@/lib/page-access";

export const Route = createFileRoute("/clients")({
  beforeLoad: staffPage,
  component: ClientsPage,
});

function ClientsPage() {
  const query = useQuery({ queryKey: ["clients"], queryFn: () => listClientsFn({ data: {} }) });
  return (
    <AppShell>
      <PageHeader
        eyebrow="People"
        title="Clients"
        description="Each client, their onboarding, and who can open their portal."
      />
      {query.isLoading && <LoadingBlock label="Loading clients…" />}
      {query.error && <ErrorBlock error={query.error} onRetry={() => query.refetch()} />}
      {query.data?.clients.length === 0 && (
        <EmptyState
          icon={<Users />}
          title="No clients yet"
          description="A client is added when you create their onboarding."
        />
      )}
      <div className="space-y-5">
        {query.data?.clients.map((c) => (
          <Panel
            key={c.id}
            title={c.name}
            actions={
              <Button asChild size="sm" variant="outline">
                <Link to="/clients/$clientId" params={{ clientId: c.id }}>
                  Open <ArrowRight />
                </Link>
              </Button>
            }
          >
            <div className="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {c.projects.map((p) => (
                <Link
                  key={p.id}
                  to="/projects/$projectId"
                  params={{ projectId: p.id }}
                  className="font-medium text-primary hover:underline"
                >
                  {p.name}
                  {p.archived ? " (archived)" : ""}
                </Link>
              ))}
            </div>
            <ClientAccessPanel client={c} emailConfigured={query.data.emailConfigured} />
          </Panel>
        ))}
      </div>
    </AppShell>
  );
}
