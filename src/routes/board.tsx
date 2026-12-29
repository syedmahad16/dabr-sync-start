import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { ArrowRight, ClipboardCheck, Inbox, Plus } from "lucide-react";
import { AppShell, PageHeader } from "@/components/app/app-shell";
import { EmptyState, ErrorBlock, LoadingBlock } from "@/components/app/bits";
import { RequirementCard } from "@/components/app/requirement-card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { getAdminBoardDataFn } from "@/functions/checks";
import { computeProgress, gateIndex, isActionable, isCleared } from "@/lib/domain";
import {
  groupBy,
  isStuck,
  latestBy,
  type EvidenceRow,
  type ProjectRow,
  type RequirementRow,
  type VerificationRow,
} from "@/lib/types";
import { staffPage } from "@/lib/page-access";

export const Route = createFileRoute("/board")({
  beforeLoad: staffPage,
  component: ReviewQueuePage,
});

const FILTERS = [
  { key: "review", label: "Needs review" },
  { key: "team", label: "Team tasks" },
  { key: "rejected", label: "Sent back" },
  { key: "client", label: "With client" },
  { key: "open", label: "All open" },
] as const;
type FilterKey = (typeof FILTERS)[number]["key"];

function ReviewQueuePage() {
  const query = useQuery({ queryKey: ["board"], queryFn: () => getAdminBoardDataFn() });
  const [filter, setFilter] = useState<FilterKey>("review");
  const [projectFilter, setProjectFilter] = useState<string>("all");

  const data = useMemo(() => {
    if (!query.data) return null;
    const projects = query.data.projects as ProjectRow[];
    const reqs = query.data.requirements as RequirementRow[];
    const byProject = groupBy(reqs, (r) => r.project_id);
    const progressByProject = new Map(
      projects.map((p) => [p.id, computeProgress(byProject.get(p.id) ?? [])]),
    );

    const latest = latestBy(query.data.evidence as EvidenceRow[]);

    const matches: Record<FilterKey, (r: RequirementRow) => boolean> = {
      // Calls for help are answered on the Requests page, so nothing is listed twice.
      review: (r) => r.status === "submitted" && !isStuck(latest.get(r.id)),
      team: (r) =>
        r.owner === "internal" &&
        !isCleared(r.status) &&
        isActionable(r, progressByProject.get(r.project_id)!),
      rejected: (r) => r.status === "rejected",
      client: (r) =>
        r.owner === "client" &&
        (r.status === "requested" || r.status === "not_started") &&
        isActionable(r, progressByProject.get(r.project_id)!),
      open: (r) => !isCleared(r.status),
    };

    const counts = Object.fromEntries(
      FILTERS.map((f) => [f.key, reqs.filter(matches[f.key]).length]),
    ) as Record<FilterKey, number>;

    const visible = reqs
      .filter(matches[filter])
      .filter((r) => projectFilter === "all" || r.project_id === projectFilter)
      .sort((a, b) => gateIndex(a.gate) - gateIndex(b.gate));

    return {
      projects,
      counts,
      groups: projects
        .map((p) => ({ project: p, reqs: visible.filter((r) => r.project_id === p.id) }))
        .filter((g) => g.reqs.length > 0),
      evidence: latest,
      checks: groupBy(query.data.verifications as VerificationRow[], (v) => v.requirement_id),
      facts: new Map(
        Array.from(groupBy(query.data.facts ?? [], (f) => f.project_id).entries()).map(
          ([pid, rows]) => [pid, new Map(rows.map((f) => [f.fact_key, f.value]))],
        ),
      ),
    };
  }, [query.data, filter, projectFilter]);

  return (
    <AppShell>
      <PageHeader
        eyebrow="Verification"
        title={
          <>
            Review <span className="font-accent">queue.</span>
          </>
        }
        description="“Client said they did it” never counts. Check each submission, then verify, send back, or waive with a reason."
        actions={
          <Button variant="outline" asChild>
            <Link to="/admin">
              <Plus /> New onboarding
            </Link>
          </Button>
        }
      />

      {query.isLoading && <LoadingBlock label="Loading queue…" />}
      {query.error && <ErrorBlock error={query.error} onRetry={() => query.refetch()} />}

      {data && (
        <div className="animate-fade-up">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1 rounded-lg border bg-card p-1 shadow-card">
              {FILTERS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setFilter(f.key)}
                  className={cn(
                    "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                    filter === f.key
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:bg-muted",
                  )}
                >
                  {f.label}
                  <span
                    className={cn(
                      "rounded-full px-1.5 text-[10px] tabular-nums",
                      filter === f.key ? "bg-white/20" : "bg-muted",
                    )}
                  >
                    {data.counts[f.key]}
                  </span>
                </button>
              ))}
            </div>
            {data.projects.length > 1 && (
              <select
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
                className="h-9 rounded-lg border bg-card px-3 text-sm shadow-card"
                aria-label="Filter by project"
              >
                <option value="all">All projects</option>
                {data.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {data.projects.length === 0 ? (
            <EmptyState
              icon={<ClipboardCheck />}
              title="No projects yet"
              description="Run an onboarding first. Client submissions will show up here for review."
              action={
                <Button asChild>
                  <Link to="/admin">
                    <Plus /> New onboarding
                  </Link>
                </Button>
              }
            />
          ) : data.groups.length === 0 ? (
            <EmptyState
              icon={<Inbox />}
              title="Nothing here"
              description={
                filter === "review"
                  ? "No client submissions are waiting for review. Nice."
                  : "No requirements match this filter."
              }
            />
          ) : (
            <div className="space-y-8">
              {data.groups.map(({ project, reqs }) => (
                <section key={project.id}>
                  <div className="mb-2 flex items-center justify-between">
                    <h2 className="text-sm font-semibold">
                      {project.name}
                      <span className="ml-2 font-normal text-muted-foreground">{reqs.length}</span>
                    </h2>
                    <Link
                      to="/projects/$projectId"
                      params={{ projectId: project.id }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      Open project <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                  <div className="space-y-2">
                    {reqs.map((r) => (
                      <RequirementCard
                        key={r.id}
                        req={r}
                        evidence={data.evidence.get(r.id)}
                        checks={data.checks.get(r.id) ?? []}
                        facts={data.facts.get(r.project_id)}
                        onChanged={() => query.refetch()}
                        defaultOpen={filter === "review"}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      )}
    </AppShell>
  );
}
