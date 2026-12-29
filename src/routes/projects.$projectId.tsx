import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  Archive,
  ArrowLeft,
  Check,
  ClipboardList,
  ExternalLink,
  FileText,
  Link2,
  ListChecks,
  Lock,
} from "lucide-react";
import { ArchiveProjectsDialog } from "@/components/app/archive-projects-dialog";
import { ProjectClientAccess } from "@/components/app/client-access";
import { RestoreProjectButton } from "@/components/app/restore-project-button";
import { AppShell, PageHeader } from "@/components/app/app-shell";
import {
  Chip,
  ErrorBlock,
  GateStepper,
  LoadingBlock,
  Panel,
  ProgressRing,
  timeAgo,
} from "@/components/app/bits";
import { RequirementCard } from "@/components/app/requirement-card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { getProjectDetailFn } from "@/functions/projects";
import {
  computeProgress,
  FEATURE_LABELS,
  GATE_LABELS,
  GATE_ORDER,
  gateIndex,
  humanize,
  type GateKey,
} from "@/lib/domain";
import { copyPortalLink } from "@/lib/portal-link";
import {
  groupBy,
  latestBy,
  type EvidenceRow,
  type ProjectRow,
  type RequirementRow,
  type VerificationRow,
} from "@/lib/types";
import { staffPage } from "@/lib/page-access";

export const Route = createFileRoute("/projects/$projectId")({
  beforeLoad: staffPage,
  component: ProjectPage,
});

const SOURCE_LABELS: Record<string, string> = {
  sow: "Scope of Work",
  preexisting_qa: "Q&A",
  transcript: "Transcript",
  team: "Added by you",
  client: "Client",
  inferred: "Inferred",
};

function ProjectPage() {
  const { projectId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [archiving, setArchiving] = useState(false);
  const query = useQuery({
    queryKey: ["project", projectId],
    queryFn: () => getProjectDetailFn({ data: projectId }),
  });

  const view = useMemo(() => {
    if (!query.data?.project) return null;
    const reqs = query.data.requirements as RequirementRow[];
    return {
      project: query.data.project as ProjectRow,
      reqs,
      progress: computeProgress(reqs),
      byGate: groupBy(
        [...reqs].sort((a, b) => gateIndex(a.gate) - gateIndex(b.gate)),
        (r) => r.gate,
      ),
      evidence: latestBy(query.data.evidence as EvidenceRow[]),
      checks: groupBy(query.data.verifications as VerificationRow[], (v) => v.requirement_id),
      facts: query.data.facts as Array<{
        fact_key: string;
        value: unknown;
        source: string;
        source_quote: string | null;
        confidence: string;
      }>,
      factMap: new Map(
        (query.data.facts as Array<{ fact_key: string; value: unknown }>).map((f) => [
          f.fact_key,
          typeof f.value === "string" ? f.value : JSON.stringify(f.value ?? ""),
        ]),
      ),
      events: query.data.events as Array<{
        actor: string;
        event_type: string;
        payload: Record<string, unknown>;
        created_at: string;
      }>,
    };
  }, [query.data]);

  return (
    <AppShell>
      <Link
        to="/"
        className="mb-4 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> All projects
      </Link>

      {query.isLoading && <LoadingBlock label="Loading project…" />}
      {query.error && <ErrorBlock error={query.error} onRetry={() => query.refetch()} />}
      {query.data && !query.data.project && <ErrorBlock error={new Error("Project not found.")} />}

      {view && (
        <div className="animate-fade-up">
          <PageHeader
            eyebrow={
              view.progress.allClear ? "Ready for go-live" : GATE_LABELS[view.progress.currentGate]
            }
            title={view.project.name}
            description={`Created ${timeAgo(view.project.created_at)} · ${view.progress.cleared} of ${view.progress.total} requirements cleared`}
            actions={
              <>
                <Button variant="ghost" size="sm" onClick={() => copyPortalLink(projectId)}>
                  <Link2 /> Copy portal link
                </Button>
                <Button variant="outline" size="sm" asChild>
                  <Link to="/portal/$projectId" params={{ projectId }} target="_blank">
                    <ExternalLink /> Client portal
                  </Link>
                </Button>
                <Button variant="outline" size="sm" asChild>
                  <Link
                    to="/questions/$projectId"
                    params={{ projectId }}
                    search={{ answers: false }}
                  >
                    <ClipboardList /> Questions
                  </Link>
                </Button>
                <Button variant="outline" size="sm" asChild>
                  <Link
                    to="/questions/$projectId"
                    params={{ projectId }}
                    search={{ answers: true }}
                  >
                    <ListChecks /> Questions + answers
                  </Link>
                </Button>
                <Button size="sm" asChild>
                  <Link to="/brief/$projectId" params={{ projectId }}>
                    <FileText /> Build brief
                  </Link>
                </Button>
                {!view.project.archived_at && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setArchiving(true)}
                    aria-label="Archive onboarding"
                  >
                    <Archive />
                  </Button>
                )}
                <ArchiveProjectsDialog
                  open={archiving}
                  onOpenChange={setArchiving}
                  projects={[{ id: projectId, name: view.project.name }]}
                  onArchived={() => {
                    void queryClient.invalidateQueries({ queryKey: ["board"] });
                    void queryClient.invalidateQueries({ queryKey: ["project", projectId] });
                    void queryClient.invalidateQueries({ queryKey: ["portal", projectId] });
                    void navigate({ to: "/" });
                  }}
                />
              </>
            }
          />

          {view.project.archived_at && (
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/30 bg-warning-soft px-5 py-4 text-sm">
              <span className="flex items-center gap-2 font-medium text-warning">
                <Archive className="h-4 w-4 shrink-0" />
                Archived {timeAgo(view.project.archived_at)}. The client can&apos;t open their
                portal, and steps can&apos;t be changed until you restore it.
              </span>
              <RestoreProjectButton
                project={view.project}
                onRestored={() => {
                  void queryClient.invalidateQueries({ queryKey: ["board"] });
                  void queryClient.invalidateQueries({ queryKey: ["project", projectId] });
                  void queryClient.invalidateQueries({ queryKey: ["portal", projectId] });
                }}
              />
            </div>
          )}

          {view.project.tier_snapshot && (
            <p className="mb-6 text-sm text-muted-foreground">
              Started from the{" "}
              <span className="font-medium text-foreground">{view.project.tier_snapshot.name}</span>{" "}
              tier
              {view.project.tier_snapshot.changes.length > 0
                ? `. Changed for this client: ${view.project.tier_snapshot.changes.join("; ")}`
                : ", with no changes"}
              .
            </p>
          )}

          <div className="mb-8 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
            <Panel
              title="Stages"
              description="The earliest stage with open work, across all features."
            >
              <div className="flex items-center gap-5">
                <ProgressRing
                  value={
                    view.progress.total ? (view.progress.cleared / view.progress.total) * 100 : 0
                  }
                  size={72}
                  stroke={7}
                />
                <div className="flex-1">
                  <GateStepper gateStatus={view.progress.gateStatus} />
                </div>
              </div>
            </Panel>
            <Panel
              title="Feature readiness"
              description="Each feature only waits on what blocks it. A pending A2P review never holds up the website."
            >
              {view.progress.features.length === 0 ? (
                <p className="text-sm text-muted-foreground">No feature-specific requirements.</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {view.progress.features.map((f) => (
                    <div key={f.feature} className="rounded-lg border px-3 py-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">
                          {FEATURE_LABELS[f.feature] ?? f.feature}
                        </span>
                        {f.ready ? (
                          <Chip tone="success">
                            <Check className="h-3 w-3" /> Ready
                          </Chip>
                        ) : (
                          <Chip tone="brand">{GATE_LABELS[GATE_ORDER[f.gateIndex]]}</Chip>
                        )}
                      </div>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-success transition-all"
                          style={{ width: `${f.total ? (f.cleared / f.total) * 100 : 0}%` }}
                        />
                      </div>
                      <div className="mt-1 text-[11px] text-muted-foreground">
                        {f.cleared}/{f.total} cleared
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          </div>

          <Tabs defaultValue="requirements">
            <TabsList>
              <TabsTrigger value="requirements">Requirements ({view.reqs.length})</TabsTrigger>
              <TabsTrigger value="facts">Facts ({view.facts.length})</TabsTrigger>
              <TabsTrigger value="access">Client access</TabsTrigger>
              <TabsTrigger value="activity">Activity</TabsTrigger>
            </TabsList>

            <TabsContent value="requirements" className="mt-5 space-y-8">
              {GATE_ORDER.filter((g) => view.byGate.has(g)).map((g) => {
                const list = view.byGate.get(g)!;
                const st = view.progress.gateStatus[g as GateKey];
                return (
                  <section key={g}>
                    <div className="mb-2 flex items-center gap-2">
                      <span
                        className={cn(
                          "flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold",
                          st === "passed"
                            ? "bg-success text-white"
                            : st === "open"
                              ? "bg-primary text-primary-foreground"
                              : "bg-muted text-muted-foreground",
                        )}
                      >
                        {st === "passed" ? (
                          <Check className="h-3 w-3" />
                        ) : st === "locked" ? (
                          <Lock className="h-2.5 w-2.5" />
                        ) : (
                          gateIndex(g) + 1
                        )}
                      </span>
                      <h3 className="text-sm font-semibold">{GATE_LABELS[g as GateKey]}</h3>
                      <span className="text-xs text-muted-foreground">
                        {
                          list.filter((r) => r.status === "verified" || r.status === "waived")
                            .length
                        }
                        /{list.length}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {list.map((r) => (
                        <RequirementCard
                          key={r.id}
                          req={r}
                          evidence={view.evidence.get(r.id)}
                          checks={view.checks.get(r.id) ?? []}
                          facts={view.factMap}
                          onChanged={() => query.refetch()}
                          defaultOpen={Boolean(view.evidence.get(r.id))}
                          hideGate
                        />
                      ))}
                    </div>
                  </section>
                );
              })}
            </TabsContent>

            <TabsContent value="facts" className="mt-5">
              <Panel bodyClassName="p-0">
                {view.facts.length === 0 ? (
                  <p className="p-5 text-sm text-muted-foreground">
                    No confirmed facts were saved for this project.
                  </p>
                ) : (
                  <div className="divide-y">
                    {view.facts.map((f, i) => (
                      <div
                        key={`${f.fact_key}-${i}`}
                        className="grid gap-1 px-5 py-3 sm:grid-cols-[220px_1fr]"
                      >
                        <div>
                          <code className="font-mono text-xs text-muted-foreground">
                            {f.fact_key}
                          </code>
                          <div className="mt-0.5 text-[11px] text-muted-foreground">
                            {SOURCE_LABELS[f.source] ?? f.source} · {f.confidence}
                          </div>
                        </div>
                        <div className="text-sm">
                          {typeof f.value === "string" ? f.value : JSON.stringify(f.value)}
                          {f.source_quote && (
                            <div className="mt-1 border-l-2 pl-2 text-xs italic text-muted-foreground">
                              “{f.source_quote}”
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>
            </TabsContent>

            <TabsContent value="access" className="mt-5">
              <ProjectClientAccess projectId={projectId} />
            </TabsContent>

            <TabsContent value="activity" className="mt-5">
              <Panel bodyClassName="p-0">
                {view.events.length === 0 ? (
                  <p className="p-5 text-sm text-muted-foreground">No activity recorded yet.</p>
                ) : (
                  <ol className="divide-y">
                    {view.events.map((e, i) => (
                      <li
                        key={i}
                        className="flex items-start justify-between gap-4 px-5 py-3 text-sm"
                      >
                        <div>
                          <span className="font-medium">
                            {e.actor === "client" ? "Client" : e.actor}
                          </span>{" "}
                          <span className="text-muted-foreground">
                            {humanize(e.event_type).toLowerCase()}
                          </span>
                          {typeof e.payload?.title === "string" && (
                            <span> · {e.payload.title}</span>
                          )}
                          {typeof e.payload?.reason === "string" && e.payload.reason && (
                            <div className="mt-0.5 text-xs text-muted-foreground">
                              “{e.payload.reason}”
                            </div>
                          )}
                        </div>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {timeAgo(e.created_at)}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </Panel>
            </TabsContent>
          </Tabs>
        </div>
      )}
    </AppShell>
  );
}
