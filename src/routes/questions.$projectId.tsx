import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { ArrowLeft, Download, Printer } from "lucide-react";
import { BrandMark } from "@/components/app/app-shell";
import { ErrorBlock, LoadingBlock } from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import { getProjectDetailFn } from "@/functions/projects";
import { GATE_LABELS, GATE_ORDER, MODULE_LABELS, type GateKey } from "@/lib/domain";
import { buildExport, questionsToCsv, type ExportQuestion } from "@/lib/questions-export";
import { latestBy, type EvidenceRow, type ProjectRow, type RequirementRow } from "@/lib/types";
import { cn } from "@/lib/utils";
import { staffPage } from "@/lib/page-access";

/**
 * Admin-only export of every question the client is asked: on its own (to
 * share or go through on a call) or with the client's latest answers.
 * Print / save as PDF, or download a CSV for a spreadsheet.
 */
export const Route = createFileRoute("/questions/$projectId")({
  beforeLoad: staffPage,
  validateSearch: (search: Record<string, unknown>): { answers?: boolean } => ({
    answers: search.answers === true || search.answers === "true" || search.answers === 1,
  }),
  component: QuestionsExportPage,
});

function downloadCsv(name: string, questions: ExportQuestion[], withAnswers: boolean) {
  const blob = new Blob([questionsToCsv(questions, withAnswers)], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name.replace(/[^\w-]+/g, "-").replace(/-+/g, "-")}-${withAnswers ? "answers" : "questions"}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function QuestionsExportPage() {
  const { projectId } = Route.useParams();
  const { answers: withAnswers = false } = Route.useSearch();
  const query = useQuery({
    queryKey: ["project", projectId],
    queryFn: () => getProjectDetailFn({ data: projectId }),
  });

  const view = useMemo(() => {
    if (!query.data?.project) return null;
    const reqs = query.data.requirements as RequirementRow[];
    const questions = buildExport(
      reqs,
      latestBy(query.data.evidence as EvidenceRow[]),
      withAnswers,
    );
    const byGate = GATE_ORDER.map((g) => ({
      gate: g,
      items: questions.filter((q) => q.gate === g),
    })).filter((g) => g.items.length);
    return {
      project: query.data.project as ProjectRow,
      questions,
      byGate,
      answered: questions.filter((q) => q.answeredAt).length,
    };
  }, [query.data, withAnswers]);

  return (
    <div className="min-h-screen bg-background print:bg-white">
      <div className="no-print sticky top-0 z-10 border-b bg-card/90 backdrop-blur">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-6 py-3">
          <Link
            to="/projects/$projectId"
            params={{ projectId }}
            className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" /> Back to project
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-full border bg-card p-0.5 text-xs font-medium">
              {[
                { label: "Questions only", value: false },
                { label: "With answers", value: true },
              ].map((o) => (
                <Link
                  key={o.label}
                  to="/questions/$projectId"
                  params={{ projectId }}
                  search={{ answers: o.value }}
                  className={cn(
                    "rounded-full px-3 py-1.5 transition-colors",
                    withAnswers === o.value
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {o.label}
                </Link>
              ))}
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={!view}
              onClick={() => view && downloadCsv(view.project.name, view.questions, withAnswers)}
            >
              <Download /> CSV
            </Button>
            <Button size="sm" onClick={() => window.print()} disabled={!view}>
              <Printer /> Print / save PDF
            </Button>
          </div>
        </div>
      </div>

      <main className="mx-auto max-w-4xl px-6 py-10 print:p-0">
        {query.isLoading && <LoadingBlock label="Collecting the questions…" />}
        {query.error && <ErrorBlock error={query.error} />}

        {view && (
          <article className="rounded-2xl border bg-card p-8 sm:p-12 print:rounded-none print:border-0 print:p-0">
            <header className="flex flex-wrap items-start justify-between gap-6 border-b pb-8">
              <div>
                <p className="text-sm font-medium text-muted-foreground">
                  {withAnswers ? (
                    <>
                      Onboarding <span className="font-accent text-base">answers</span>
                    </>
                  ) : (
                    <>
                      Onboarding <span className="font-accent text-base">questions</span>
                    </>
                  )}
                </p>
                <h1 className="mt-1 text-3xl font-semibold tracking-tight">{view.project.name}</h1>
                <p className="mt-2 text-sm text-muted-foreground">
                  {view.questions.length} questions for the client
                  {withAnswers ? ` · ${view.answered} answered` : ""} · Printed{" "}
                  {new Date().toLocaleDateString()} · Internal: not for sharing with answers
                </p>
              </div>
              <BrandMark />
            </header>

            {view.byGate.map(({ gate, items }) => (
              <section key={gate} className="mt-10">
                <h2 className="text-lg font-semibold">
                  {GATE_LABELS[gate as GateKey]}{" "}
                  <span className="text-sm font-normal text-muted-foreground">
                    · {items.length} question{items.length === 1 ? "" : "s"}
                  </span>
                </h2>
                <ol className="mt-4 space-y-4">
                  {items.map((q, i) => (
                    <li
                      key={q.id}
                      className="break-inside-avoid rounded-xl border p-5 print:rounded-none print:border-x-0 print:border-t-0 print:px-0"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <h3 className="font-semibold">
                          <span className="mr-1.5 text-muted-foreground">{i + 1}.</span>
                          {q.title}
                        </h3>
                        <div className="flex flex-wrap gap-1.5 text-[11px]">
                          <span className="rounded-full bg-brand-soft px-2 py-0.5 font-medium text-primary">
                            {MODULE_LABELS[q.module] ?? q.module}
                          </span>
                          {q.custom && (
                            <span className="rounded-full border px-2 py-0.5 text-muted-foreground">
                              Custom
                            </span>
                          )}
                          {withAnswers && (
                            <span
                              className={cn(
                                "rounded-full px-2 py-0.5 font-medium",
                                q.status === "Verified" || q.status === "Waived"
                                  ? "bg-success-soft text-success"
                                  : q.status === "Sent back"
                                    ? "bg-danger-soft text-danger"
                                    : "bg-muted text-muted-foreground",
                              )}
                            >
                              {q.status}
                            </span>
                          )}
                        </div>
                      </div>
                      {q.intro && (
                        <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">
                          {q.intro}
                        </p>
                      )}

                      {!withAnswers && q.steps.length > 0 && (
                        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm">
                          {q.steps.map((s, k) => (
                            <li key={k}>{s}</li>
                          ))}
                        </ol>
                      )}

                      {q.fields.length > 0 && (
                        <dl className="mt-3 divide-y rounded-lg border text-sm print:border-0">
                          {q.fields.map((f, k) => (
                            <div key={k} className="grid gap-1 px-3 py-2 sm:grid-cols-[40%_1fr]">
                              <dt className="font-medium">
                                {f.label}
                                {!withAnswers && f.detail && (
                                  <span className="block text-xs font-normal text-muted-foreground">
                                    {f.detail}
                                  </span>
                                )}
                              </dt>
                              <dd className="whitespace-pre-wrap">
                                {withAnswers ? (
                                  f.answer?.length ? (
                                    f.answer.map((line, m) => <div key={m}>{line}</div>)
                                  ) : (
                                    <span className="text-muted-foreground">No answer yet</span>
                                  )
                                ) : (
                                  <span className="block h-5 border-b border-dashed print:h-6" />
                                )}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      )}

                      {withAnswers &&
                        (q.note || q.stuck || (!q.fields.length && !q.answeredAt)) && (
                          <div
                            className={cn(
                              "mt-3 rounded-lg px-3 py-2 text-sm",
                              q.stuck ? "bg-danger-soft" : "bg-muted",
                            )}
                          >
                            <span className="font-medium">
                              {q.stuck
                                ? "Client is stuck: "
                                : q.fields.length
                                  ? "Client note: "
                                  : "Client: "}
                            </span>
                            {q.note ?? "No answer yet"}
                          </div>
                        )}

                      {withAnswers && q.answeredAt && (
                        <p className="mt-2 text-xs text-muted-foreground">
                          Answered {new Date(q.answeredAt).toLocaleString()}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </article>
        )}
      </main>
    </div>
  );
}
