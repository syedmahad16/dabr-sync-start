import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { AlertTriangle, ArrowLeft, Printer } from "lucide-react";
import { BrandMark } from "@/components/app/app-shell";
import { ErrorBlock, LoadingBlock } from "@/components/app/bits";
import { EvidenceView } from "@/components/app/requirement-card";
import { Button } from "@/components/ui/button";
import { getProjectDetailFn } from "@/functions/projects";
import {
  computeProgress,
  GATE_LABELS,
  MODULE_LABELS,
  isCleared,
  humanize,
  type GateKey,
} from "@/lib/domain";
import { FACT_CATALOG } from "@/lib/fact-catalog";
import {
  groupBy,
  latestBy,
  type EvidenceRow,
  type ProjectRow,
  type RequirementRow,
} from "@/lib/types";
import { staffPage } from "@/lib/page-access";

export const Route = createFileRoute("/brief/$projectId")({
  beforeLoad: staffPage,
  component: BuildBriefPage,
});

const FACT_LABELS = new Map(FACT_CATALOG.map((f) => [f.key, f.label]));

function BuildBriefPage() {
  const { projectId } = Route.useParams();
  const query = useQuery({
    queryKey: ["project", projectId],
    queryFn: () => getProjectDetailFn({ data: projectId }),
  });

  const view = useMemo(() => {
    if (!query.data?.project) return null;
    const reqs = query.data.requirements as RequirementRow[];
    const facts = query.data.facts as Array<{ fact_key: string; value: unknown }>;
    return {
      project: query.data.project as ProjectRow,
      progress: computeProgress(reqs),
      cleared: reqs.filter((r) => isCleared(r.status)),
      open: reqs.filter((r) => !isCleared(r.status)),
      modules: Array.from(new Set(reqs.map((r) => r.module))),
      factsByModule: groupBy(facts, (f) => f.fact_key.split(".")[0] ?? "other"),
      evidence: latestBy(query.data.evidence as EvidenceRow[]),
    };
  }, [query.data]);

  return (
    <div className="min-h-screen bg-muted/40 print:bg-white">
      <div className="no-print sticky top-0 z-10 border-b bg-card/90 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-3">
          <Link
            to="/projects/$projectId"
            params={{ projectId }}
            className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" /> Back to project
          </Link>
          <Button size="sm" onClick={() => window.print()}>
            <Printer /> Print / save PDF
          </Button>
        </div>
      </div>

      <main className="mx-auto max-w-4xl px-6 py-10 print:p-0">
        {query.isLoading && <LoadingBlock label="Building the brief…" />}
        {query.error && <ErrorBlock error={query.error} />}

        {view && (
          <article className="rounded-2xl border bg-card p-8 shadow-card sm:p-12 print:rounded-none print:border-0 print:shadow-none">
            <header className="flex flex-wrap items-start justify-between gap-6 border-b pb-8">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                  Build brief
                </p>
                <h1 className="mt-1 text-3xl font-semibold tracking-tight">{view.project.name}</h1>
                <p className="mt-2 text-sm text-muted-foreground">
                  Generated {new Date().toLocaleDateString()} from verified and waived requirements
                  only ·{" "}
                  {view.progress.allClear
                    ? "All stages passed"
                    : `Current stage: ${GATE_LABELS[view.progress.currentGate as GateKey]}`}
                </p>
              </div>
              <BrandMark />
            </header>

            <section className="mt-8">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Modules in scope
              </h2>
              <div className="mt-3 flex flex-wrap gap-2">
                {view.modules.map((m) => (
                  <span key={m} className="rounded-full border px-3 py-1 text-sm font-medium">
                    {MODULE_LABELS[m] ?? m}
                  </span>
                ))}
              </div>
            </section>

            {view.open.length > 0 && (
              <section className="mt-8 rounded-lg border border-warning/30 bg-warning-soft p-4 text-sm">
                <div className="flex items-center gap-2 font-medium text-warning">
                  <AlertTriangle className="h-4 w-4" /> {view.open.length} requirement
                  {view.open.length === 1 ? " is" : "s are"} still open and not in this brief
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {view.open.map((r) => r.title).join(" · ")}
                </p>
              </section>
            )}

            {view.factsByModule.size > 0 && (
              <section className="mt-10">
                <h2 className="text-lg font-semibold">Confirmed facts</h2>
                <div className="mt-4 grid gap-6 sm:grid-cols-2">
                  {Array.from(view.factsByModule.entries()).map(([mod, facts]) => (
                    <div key={mod} className="break-inside-avoid">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        {MODULE_LABELS[mod] ?? humanize(mod)}
                      </h3>
                      <dl className="mt-2 space-y-2">
                        {facts.map((f, i) => (
                          <div key={i}>
                            <dt className="text-xs text-muted-foreground">
                              {FACT_LABELS.get(f.fact_key) ??
                                humanize(f.fact_key.split(".").slice(1).join(".") || f.fact_key)}
                            </dt>
                            <dd className="text-sm font-medium">
                              {typeof f.value === "string" ? f.value : JSON.stringify(f.value)}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="mt-10">
              <h2 className="text-lg font-semibold">
                Verified requirements{" "}
                <span className="font-normal text-muted-foreground">
                  ({view.cleared.length}/{view.cleared.length + view.open.length})
                </span>
              </h2>
              {view.cleared.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">
                  Nothing verified yet. Verify items in the review queue to fill this brief.
                </p>
              ) : (
                <ul className="mt-4 space-y-4">
                  {view.cleared.map((r) => (
                    <li key={r.id} className="break-inside-avoid border-l-2 border-success pl-4">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-medium">{r.title}</span>
                        <span className="text-xs text-muted-foreground">
                          {MODULE_LABELS[r.module] ?? r.module} ·{" "}
                          {r.status === "waived" ? "Waived" : "Verified"}
                        </span>
                      </div>
                      {r.status === "waived" && r.waiver_reason && (
                        <p className="mt-1 text-xs text-muted-foreground">
                          Waived: {r.waiver_reason}
                        </p>
                      )}
                      {view.evidence.get(r.id) && (
                        <div className="mt-2">
                          <EvidenceView req={r} evidence={view.evidence.get(r.id)} />
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </article>
        )}
      </main>
    </div>
  );
}
