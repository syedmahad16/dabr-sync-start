import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { copyPortalLink } from "@/lib/portal-link";
import {
  Archive,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  FileText,
  FolderKanban,
  Hourglass,
  Link2,
  ListChecks,
  MoreHorizontal,
  Plus,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { AppShell, PageHeader } from "@/components/app/app-shell";
import {
  EmptyState,
  ErrorBlock,
  FeatureChips,
  LoadingBlock,
  ProgressRing,
  StatCard,
  timeAgo,
} from "@/components/app/bits";
import {
  ArchiveProjectsDialog,
  type ArchivableProject,
} from "@/components/app/archive-projects-dialog";
import { RestoreProjectButton } from "@/components/app/restore-project-button";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { getAdminBoardDataFn } from "@/functions/checks";
import { computeProgress, GATE_LABELS, isActionable, type GateKey } from "@/lib/domain";
import { groupBy, type ProjectRow, type RequirementRow } from "@/lib/types";
import { staffPage } from "@/lib/page-access";

export const Route = createFileRoute("/")({
  beforeLoad: staffPage,
  component: DashboardPage,
});

type Filter = "all" | "review" | "client" | "sent_back" | "ready" | "archived";
type Sort = "newest" | "oldest" | "name" | "least_progress";

const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: "all", label: "All" },
  { key: "review", label: "Needs review" },
  { key: "client", label: "With client" },
  { key: "sent_back", label: "Sent back" },
  { key: "ready", label: "Ready" },
  { key: "archived", label: "Archived" },
];

const ANSWERED = new Set(["submitted", "verified", "rejected"]);

function DashboardPage() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["board"], queryFn: () => getAdminBoardDataFn() });

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("newest");
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [toArchive, setToArchive] = useState<ArchivableProject[]>([]);

  const view = useMemo(() => {
    if (!query.data) return null;
    const projects = query.data.projects as ProjectRow[];
    const archived = query.data.archived as ProjectRow[];
    const reqs = query.data.requirements as RequirementRow[];
    const byProject = groupBy(reqs, (r) => r.project_id);
    const rows = projects.map((p) => {
      const pr = byProject.get(p.id) ?? [];
      const progress = computeProgress(pr);
      return {
        project: p,
        progress,
        pct: progress.total ? (progress.cleared / progress.total) * 100 : 0,
        answered: pr.filter((r) => ANSWERED.has(r.status)).length,
        needsReview: pr.filter((r) => r.status === "submitted").length,
        waitingClient: pr.filter(
          (r) =>
            r.owner === "client" &&
            (r.status === "requested" || r.status === "not_started") &&
            isActionable(r, progress),
        ).length,
        sentBack: pr.filter((r) => r.status === "rejected").length,
      };
    });
    const counts: Record<Filter, number> = {
      all: rows.length,
      review: rows.filter((r) => r.needsReview > 0).length,
      client: rows.filter((r) => r.waitingClient > 0).length,
      sent_back: rows.filter((r) => r.sentBack > 0).length,
      ready: rows.filter((r) => r.progress.allClear).length,
      archived: archived.length,
    };
    return {
      rows,
      archived,
      counts,
      totals: {
        active: rows.filter((r) => !r.progress.allClear).length,
        needsReview: rows.reduce((a, r) => a + r.needsReview, 0),
        waitingClient: rows.reduce((a, r) => a + r.waitingClient, 0),
        sentBack: rows.reduce((a, r) => a + r.sentBack, 0),
      },
    };
  }, [query.data]);

  const shown = useMemo(() => {
    if (!view) return [];
    const q = search.trim().toLowerCase();
    const list = view.rows.filter((r) => {
      if (q && !r.project.name.toLowerCase().includes(q)) return false;
      if (filter === "review") return r.needsReview > 0;
      if (filter === "client") return r.waitingClient > 0;
      if (filter === "sent_back") return r.sentBack > 0;
      if (filter === "ready") return r.progress.allClear;
      return true;
    });
    const by: Record<Sort, (a: (typeof list)[number], b: (typeof list)[number]) => number> = {
      newest: (a, b) => b.project.created_at.localeCompare(a.project.created_at),
      oldest: (a, b) => a.project.created_at.localeCompare(b.project.created_at),
      name: (a, b) => a.project.name.localeCompare(b.project.name),
      least_progress: (a, b) => a.pct - b.pct,
    };
    return [...list].sort(by[sort]);
  }, [view, search, filter, sort]);

  const shownArchived = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (view?.archived ?? [])
      .filter((p) => p.name.toLowerCase().includes(q))
      .sort((a, b) => (b.archived_at ?? "").localeCompare(a.archived_at ?? ""));
  }, [view, search]);

  const allShownSelected = shown.length > 0 && shown.every((r) => selected.has(r.project.id));

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function stopSelecting() {
    setSelecting(false);
    setSelected(new Set());
  }

  function chooseFilter(next: Filter) {
    setFilter(next);
    if (next === "archived") stopSelecting();
  }

  function askArchive(ids: string[]) {
    if (!view) return;
    setToArchive(
      view.rows
        .filter((r) => ids.includes(r.project.id))
        .map((r) => ({ id: r.project.id, name: r.project.name })),
    );
  }

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ["board"] });
    void queryClient.invalidateQueries({ queryKey: ["project"] });
    void queryClient.invalidateQueries({ queryKey: ["portal"] });
  }

  function afterArchive(ids: string[]) {
    queryClient.setQueryData(["board"], (old: typeof query.data) =>
      old
        ? {
            ...old,
            projects: (old.projects as ProjectRow[]).filter((p) => !ids.includes(p.id)),
            requirements: (old.requirements as RequirementRow[]).filter(
              (r) => !ids.includes(r.project_id),
            ),
          }
        : old,
    );
    setSelected((prev) => new Set([...prev].filter((id) => !ids.includes(id))));
    refresh();
  }

  return (
    <AppShell>
      <PageHeader
        eyebrow="Overview"
        title={
          <>
            Client <span className="font-accent">onboarding.</span>
          </>
        }
        description="Every client, every requirement, and what's holding each feature back."
        actions={
          <Button asChild>
            <Link to="/admin">
              <Plus /> New onboarding
            </Link>
          </Button>
        }
      />

      {query.isLoading && <LoadingBlock label="Loading projects…" />}
      {query.error && <ErrorBlock error={query.error} onRetry={() => query.refetch()} />}

      {view && (
        <div className="space-y-6 animate-fade-up">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard
              label="Active projects"
              value={view.totals.active}
              icon={<FolderKanban />}
              tone="brand"
              onClick={() => setFilter("all")}
              active={filter === "all"}
            />
            <StatCard
              label="Needs your review"
              value={view.totals.needsReview}
              icon={<ClipboardCheck />}
              tone={view.totals.needsReview ? "warning" : "neutral"}
              hint="Submitted by clients"
              onClick={() => setFilter("review")}
              active={filter === "review"}
            />
            <StatCard
              label="Waiting on clients"
              value={view.totals.waitingClient}
              icon={<Hourglass />}
              hint="Open now in their portal"
              onClick={() => setFilter("client")}
              active={filter === "client"}
            />
            <StatCard
              label="Sent back"
              value={view.totals.sentBack}
              icon={<RotateCcw />}
              tone={view.totals.sentBack ? "danger" : "neutral"}
              hint="Failed a check or review"
              onClick={() => setFilter("sent_back")}
              active={filter === "sent_back"}
            />
          </div>

          {view.totals.needsReview > 0 && (
            <Link
              to="/board"
              className="flex items-center justify-between rounded-xl border border-warning/30 bg-warning-soft px-5 py-4 text-sm transition-colors hover:border-warning/60"
            >
              <span className="flex items-center gap-2 font-medium text-warning">
                <ClipboardCheck className="h-4 w-4" />
                {view.totals.needsReview} submission{view.totals.needsReview === 1 ? "" : "s"}{" "}
                waiting for your review
              </span>
              <ArrowRight className="h-4 w-4 text-warning" />
            </Link>
          )}

          {view.rows.length === 0 && view.archived.length === 0 ? (
            <EmptyState
              icon={<FolderKanban />}
              title="No clients yet"
              description="Upload a Scope of Work and the AI will draft the onboarding checklist for you to confirm."
              action={
                <Button asChild>
                  <Link to="/admin">
                    <Plus /> Start your first onboarding
                  </Link>
                </Button>
              }
            />
          ) : (
            <div className="rounded-xl border bg-card shadow-card">
              {/* Toolbar */}
              <div className="flex flex-wrap items-center gap-3 border-b p-3">
                <div className="relative min-w-48 flex-1 sm:max-w-xs">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search clients…"
                    className="h-9 pl-8"
                    aria-label="Search clients"
                  />
                </div>
                <div className="flex flex-wrap gap-1" role="tablist" aria-label="Filter">
                  {FILTERS.map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      role="tab"
                      aria-selected={filter === f.key}
                      onClick={() => chooseFilter(f.key)}
                      className={cn(
                        "rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors",
                        filter === f.key
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground",
                      )}
                    >
                      {f.label}
                      <span className="ml-1 opacity-70">{view.counts[f.key]}</span>
                    </button>
                  ))}
                </div>
                {filter !== "archived" && (
                  <div className="ml-auto flex items-center gap-2">
                    <select
                      value={sort}
                      onChange={(e) => setSort(e.target.value as Sort)}
                      className="h-9 rounded-md border bg-card px-2 text-xs"
                      aria-label="Sort"
                    >
                      <option value="newest">Newest first</option>
                      <option value="oldest">Oldest first</option>
                      <option value="name">Name A–Z</option>
                      <option value="least_progress">Least progress</option>
                    </select>
                    <Button
                      variant={selecting ? "secondary" : "outline"}
                      size="sm"
                      onClick={() => (selecting ? stopSelecting() : setSelecting(true))}
                    >
                      {selecting ? <X /> : <ListChecks />}
                      {selecting ? "Done" : "Select"}
                    </Button>
                  </div>
                )}
              </div>

              {selecting && (
                <div className="flex items-center gap-3 border-b bg-muted/40 px-4 py-2 text-sm">
                  <Checkbox
                    checked={allShownSelected}
                    onCheckedChange={(v) =>
                      setSelected(v ? new Set(shown.map((r) => r.project.id)) : new Set())
                    }
                    aria-label="Select all shown"
                  />
                  <span className="text-muted-foreground">
                    {selected.size ? `${selected.size} selected` : "Select all shown"}
                  </span>
                  <Button
                    size="sm"
                    className="ml-auto"
                    disabled={selected.size === 0}
                    onClick={() => askArchive([...selected])}
                  >
                    <Archive /> Archive{selected.size ? ` ${selected.size}` : ""}
                  </Button>
                </div>
              )}

              {/* Rows */}
              {filter === "archived" ? (
                shownArchived.length === 0 ? (
                  <p className="px-4 py-12 text-center text-sm text-muted-foreground">
                    {view.archived.length === 0
                      ? "Nothing is archived."
                      : "No archived onboardings match."}
                  </p>
                ) : (
                  <ul className="divide-y">
                    {shownArchived.map((p) => (
                      <li key={p.id} className="flex flex-wrap items-center gap-4 px-4 py-3.5">
                        <div className="min-w-0 flex-1">
                          <Link
                            to="/projects/$projectId"
                            params={{ projectId: p.id }}
                            className="truncate text-sm font-semibold hover:text-primary"
                          >
                            {p.name}
                          </Link>
                          <p className="mt-1 text-xs text-muted-foreground">
                            Archived {timeAgo(p.archived_at ?? p.created_at)}
                            {p.archived_by ? ` by ${p.archived_by}` : ""}
                          </p>
                        </div>
                        <RestoreProjectButton project={p} onRestored={refresh} />
                      </li>
                    ))}
                  </ul>
                )
              ) : shown.length === 0 ? (
                <p className="px-4 py-12 text-center text-sm text-muted-foreground">
                  No onboardings match.{" "}
                  <button
                    type="button"
                    className="font-medium text-primary hover:underline"
                    onClick={() => {
                      setSearch("");
                      setFilter("all");
                    }}
                  >
                    Show all
                  </button>
                </p>
              ) : (
                <ul className="divide-y">
                  {shown.map(
                    ({
                      project,
                      progress,
                      pct,
                      needsReview,
                      waitingClient,
                      sentBack,
                      answered,
                    }) => {
                      const isSel = selected.has(project.id);
                      return (
                        <li
                          key={project.id}
                          className={cn(
                            "flex flex-wrap items-center gap-4 px-4 py-3.5 transition-colors hover:bg-muted/40",
                            isSel && "bg-brand-soft/60 hover:bg-brand-soft/60",
                          )}
                        >
                          {selecting && (
                            <Checkbox
                              checked={isSel}
                              onCheckedChange={() => toggle(project.id)}
                              aria-label={`Select ${project.name}`}
                            />
                          )}
                          <ProgressRing value={pct} size={44} stroke={5} />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              {selecting ? (
                                <button
                                  type="button"
                                  onClick={() => toggle(project.id)}
                                  className="truncate text-left text-sm font-semibold"
                                >
                                  {project.name}
                                </button>
                              ) : (
                                <Link
                                  to="/projects/$projectId"
                                  params={{ projectId: project.id }}
                                  className="truncate text-sm font-semibold hover:text-primary"
                                >
                                  {project.name}
                                </Link>
                              )}
                              {progress.allClear ? (
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
                                  <CheckCircle2 className="h-3.5 w-3.5" /> Ready for go-live
                                </span>
                              ) : (
                                <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                                  {GATE_LABELS[progress.currentGate as GateKey]}
                                </span>
                              )}
                            </div>
                            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                              <span>
                                {progress.cleared}/{progress.total} cleared
                              </span>
                              {needsReview > 0 && (
                                <span className="font-medium text-warning">
                                  {needsReview} to review
                                </span>
                              )}
                              {sentBack > 0 && (
                                <span className="font-medium text-danger">
                                  {sentBack} sent back
                                </span>
                              )}
                              {waitingClient > 0 && <span>{waitingClient} with client</span>}
                              {answered === 0 && <span>No answers yet</span>}
                              <span>Created {timeAgo(project.created_at)}</span>
                            </div>
                          </div>
                          <div className="hidden xl:block">
                            <FeatureChips features={progress.features} />
                          </div>
                          {!selecting && (
                            <div className="flex items-center gap-1">
                              <Button variant="outline" size="sm" asChild>
                                <Link to="/projects/$projectId" params={{ projectId: project.id }}>
                                  Open <ArrowRight />
                                </Link>
                              </Button>
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="icon" aria-label="More actions">
                                    <MoreHorizontal />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-48">
                                  <DropdownMenuItem onSelect={() => copyPortalLink(project.id)}>
                                    <Link2 /> Copy portal link
                                  </DropdownMenuItem>
                                  <DropdownMenuItem asChild>
                                    <Link
                                      to="/portal/$projectId"
                                      params={{ projectId: project.id }}
                                      target="_blank"
                                    >
                                      <ExternalLink /> Open client portal
                                    </Link>
                                  </DropdownMenuItem>
                                  <DropdownMenuItem asChild>
                                    <Link to="/brief/$projectId" params={{ projectId: project.id }}>
                                      <FileText /> Build brief
                                    </Link>
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem onSelect={() => askArchive([project.id])}>
                                    <Archive /> Archive…
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                          )}
                        </li>
                      );
                    },
                  )}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      <ArchiveProjectsDialog
        projects={toArchive}
        open={toArchive.length > 0}
        onOpenChange={(o) => !o && setToArchive([])}
        onArchived={afterArchive}
      />
    </AppShell>
  );
}
