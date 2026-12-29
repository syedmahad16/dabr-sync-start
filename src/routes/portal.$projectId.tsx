import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Hourglass,
  KeyRound,
  Loader2,
  Lock,
  MessageSquareReply,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useDraft, type DraftStatus } from "@/components/app/use-draft";
import { answerLines, firstUnfinished, pageErrors, splitIntoPages } from "@/lib/form-pages";
import { BusinessInput, BusinessOptions, isBusinessInput } from "@/components/app/business-inputs";
import { ClientShell } from "@/components/app/client-shell";
import { askClientHelp, ClientHelp } from "@/components/app/client-help";
import type { PortalStep } from "@/lib/portal-view";
import { mergeKnown, prefillShared, typedDetails, type TypedDetails } from "@/lib/shared-details";
import { signedInPage } from "@/lib/page-access";
import { clientContent, clientText } from "@/lib/client-brand";
import { EmptyState, ErrorBlock, LoadingBlock, ProgressRing } from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { getProjectPortalDataFn, submitRequirementFn } from "@/functions/projects";
import { FEATURE_LABELS, GATE_LABELS, gateIndex, type GateKey } from "@/lib/domain";
import {
  fillSteps,
  getRequirementContent,
  parseGroup,
  validateField,
  type RequirementField,
} from "@/lib/requirement-content";
import { isStuck, latestBy, type EvidenceRow, type StepDraft } from "@/lib/types";

export const Route = createFileRoute("/portal/$projectId")({
  beforeLoad: signedInPage,
  component: ClientPortalPage,
});

const OPEN = new Set(["requested", "not_started", "rejected"]);

/**
 * Rulebook approvals of built work (script, copy, design...) need something to
 * look at. Until DABR shares it (requirement description), they wait on us.
 */
function awaitingOurDraft(r: PortalStep): boolean {
  return (
    r.type === "approval" &&
    Boolean(r.template_key) &&
    !r.template_key!.startsWith("core.") &&
    !(r.description ?? "").trim()
  );
}

/** Pre-fills an answer from what we already know, so the client only checks it. */
function prefillFor(req: PortalStep, facts: Map<string, string>): Record<string, string> {
  const name = (facts.get("core.contact_name") ?? "")
    .replace(/^(dr|mr|mrs|ms|miss|mx|prof)\.?\s+/i, "")
    .trim()
    .split(/\s+/);
  const legal = facts.get("a2p.legal_name");
  const brand = facts.get("a2p.dba") ?? facts.get("core.business_name");
  const pick = (o: Record<string, string | undefined>) =>
    Object.fromEntries(Object.entries(o).filter(([, v]) => v && v.trim())) as Record<
      string,
      string
    >;
  switch (req.template_key) {
    case "core.contact_confirmed":
      return pick({
        contact_first_name: name[0],
        contact_last_name: name.slice(1).join(" "),
        contact_email: facts.get("core.contact_email"),
        contact_phone: facts.get("core.contact_phone"),
      });
    case "a2p.registration_data":
      return pick({ friendly_name: brand, legal_name: legal, ein: facts.get("a2p.ein_number") });
    case "a2p.dba_confirmed":
      return pick({ brand_name: brand, legal_name: legal });
    case "domain.registrar_identified":
      return pick({ domain: facts.get("domain.url") });
    case "booking.platform_identified": {
      // One entry per platform the scope names, e.g. "Vagaro".
      const names = (facts.get("booking.platform") ?? "")
        .replace(/\([^)]*\)/g, "")
        .split(/[,;/]| and /)
        .map((x) => x.trim())
        .filter((x) => x && !/^(unknown|not sure|tbc|tbd|none|no)\b/i.test(x));
      return names.length
        ? { platforms: JSON.stringify(names.map((platform) => ({ location: "", platform }))) }
        : {};
    }
    default:
      return {};
  }
}

/** Same detail under another name in a different step. */
const ANSWER_ALIASES: Record<string, string[]> = {
  brand_name: ["friendly_name"],
  friendly_name: ["brand_name"],
};

/**
 * Fills boxes this client already answered in another step (same field key),
 * e.g. the legal name from the A2P step. Lists (groups) aren't copied.
 */
function fromEarlierAnswers(
  fields: RequirementField[],
  answers: Map<string, string>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fields) {
    if (f.inputType === "group") continue;
    const v = [f.key, ...(ANSWER_ALIASES[f.key] ?? [])]
      .map((k) => answers.get(k))
      .find((x) => x && x.trim());
    if (v) out[f.key] = v;
  }
  return out;
}

const fieldError = validateField;

function ClientPortalPage() {
  const { projectId } = Route.useParams();
  const query = useQuery({
    queryKey: ["portal", projectId],
    queryFn: () => getProjectPortalDataFn({ data: projectId }),
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  // Saved while on this page; newer than what the page loaded with.
  const draftsHere = useRef(new Map<string, StepDraft | null>());
  const [showAllComing, setShowAllComing] = useState(false);

  const view = useMemo(() => {
    if (!query.data?.project) return null;
    const reqs = query.data.requirements;
    const client = reqs.filter((r) => r.owner === "client");
    // Within a stage: core basics first, then questions/decisions (e.g. "which
    // registrar?") before the access they lead to, then files, then access.
    const TYPE_RANK: Record<string, number> = {
      info: 1,
      decision: 1,
      approval: 1,
      file: 2,
      access: 3,
    };
    const MODULE_ORDER = [
      "core",
      "a2p",
      "voice_ai",
      "ai_chat",
      "booking",
      "website",
      "domain",
      "ghl_buildout",
    ];
    const sortKey = (r: PortalStep) =>
      (r.status === "rejected" ? 0 : 1) * 10_000 +
      gateIndex(r.gate) * 1_000 +
      (r.module === "core" ? 0 : (TYPE_RANK[r.type] ?? 4)) * 100 +
      Math.max(0, MODULE_ORDER.indexOf(r.module)) * 10 +
      (r.source === "custom" ? 1 : 0) -
      // Locations tick off services, so services come first; both before the rest.
      (r.template_key === "biz.services" ? 0.5 : r.template_key === "biz.locations" ? 0.25 : 0);
    const todo = client
      .filter((r) => OPEN.has(r.status) && !awaitingOurDraft(r))
      .sort((a, b) => sortKey(a) - sortKey(b));
    const preparing = client.filter((r) => OPEN.has(r.status) && awaitingOurDraft(r));
    const comingUp: PortalStep[] = [];
    const facts = new Map(
      ((query.data.facts ?? []) as Array<{ fact_key: string; value: string }>).map((f) => [
        f.fact_key,
        f.value,
      ]),
    );
    const evidence = latestBy(query.data.evidence as EvidenceRow[]);
    // What the client already told us in other steps (newest wins), so a detail
    // like the legal name or EIN is never typed twice.
    const answers = new Map<string, string>();
    const byOldest = [...evidence.entries()].sort((a, b) =>
      a[1].created_at.localeCompare(b[1].created_at),
    );
    for (const [reqId, ev] of byOldest) {
      if (reqs.find((r) => r.id === reqId)?.status === "rejected") continue;
      for (const [k, v] of Object.entries(ev.payload?.fields ?? {}))
        if (typeof v === "string" && v.trim()) answers.set(k, v);
    }
    // Hours, services and locations: what's on record, then what they typed in
    // other steps, so each one is only ever typed once.
    const known = mergeKnown(
      query.data.details,
      byOldest.flatMap(([reqId, ev]) => {
        const step = reqs.find((r) => r.id === reqId);
        return step && step.status !== "rejected" && !isStuck(ev)
          ? [typedDetails(step.template_key, ev.payload?.fields ?? {})]
          : [];
      }),
    );
    const askedForHelp = (r: PortalStep) => isStuck(evidence.get(r.id));
    const submitted = client.filter((r) => r.status === "submitted");
    // "I can't do this yet" answers are waiting on DABR to help, not under review.
    const helping = submitted.filter(askedForHelp);
    const inReview = submitted.filter((r) => !askedForHelp(r));
    const done = client.filter((r) => r.status === "verified" || r.status === "waived");
    return {
      project: query.data.project,
      features: query.data.features,
      clientTotal: client.length,
      todo,
      preparing,
      comingUp,
      inReview,
      helping,
      facts,
      answers,
      known,
      done,
      waitingOnUs: query.data.waiting,
      evidence,
    };
  }, [query.data]);

  const current = view?.todo.find((r) => r.id === selectedId) ?? view?.todo[0] ?? null;

  if (query.isLoading) {
    return (
      <PortalFrame>
        <LoadingBlock label="Loading your onboarding…" />
      </PortalFrame>
    );
  }
  if (query.data?.archived) {
    return (
      <PortalFrame>
        <EmptyState
          title="This onboarding isn't available"
          description="It isn't open right now. If you think it should be, please contact DABR."
        />
      </PortalFrame>
    );
  }
  if (query.error || !view) {
    return (
      <PortalFrame>
        <ErrorBlock
          error={
            query.error ??
            new Error("We couldn't find this onboarding. Please check the link you were sent.")
          }
          onRetry={query.error ? () => query.refetch() : undefined}
        />
      </PortalFrame>
    );
  }

  const doneCount = view.done.length;
  const sentCount = doneCount + view.inReview.length;
  const pct = view.clientTotal ? (sentCount / view.clientTotal) * 100 : 0;

  return (
    <PortalFrame>
      {/* Hero */}
      <section className="relative overflow-hidden rounded-2xl border bg-card p-6 shadow-card sm:p-8">
        <div className="bg-grid pointer-events-none absolute inset-0 opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent)]" />
        <div className="relative flex flex-wrap items-center gap-6">
          <ProgressRing value={pct} size={84} stroke={8} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-muted-foreground">
              Your <span className="font-accent text-base">onboarding</span>
            </p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight sm:text-4xl">
              {view.project.name}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {view.todo.length === 0
                ? `${sentCount} of ${view.clientTotal} sent · ${doneCount} verified${view.inReview.length ? `, ${view.inReview.length} in review` : ""}`
                : `${view.todo.length} step${view.todo.length === 1 ? "" : "s"} need${view.todo.length === 1 ? "s" : ""} you · ${sentCount} of ${view.clientTotal} sent (${doneCount} verified)`}
            </p>
          </div>
        </div>
        {view.features.length > 0 && (
          <div className="relative mt-6 flex flex-wrap gap-2 border-t pt-4">
            {view.features.map((f) => (
              <span
                key={f.feature}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium",
                  f.ready ? "border-success/30 bg-success-soft text-success" : "bg-card",
                )}
              >
                {f.ready ? (
                  <Check className="h-3 w-3" />
                ) : (
                  <Clock className="h-3 w-3 text-muted-foreground" />
                )}
                {clientText(FEATURE_LABELS[f.feature] ?? f.feature)}
                <span className="font-normal text-muted-foreground">
                  {f.ready ? "ready" : "in progress"}
                </span>
              </span>
            ))}
          </div>
        )}
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        {/* Current step */}
        <div>
          {current && (
            <ClientHelp
              projectId={projectId}
              requirementId={current.id}
              stepTitle={current.title}
            />
          )}
          {current ? (
            <BusinessOptions.Provider
              value={{
                services: view.known.services.map((x) => x.name),
                options: query.data?.options ?? [],
              }}
            >
              <StepForm
                key={current.id}
                req={current}
                projectId={projectId}
                previous={view.evidence.get(current.id)}
                remaining={view.todo.length}
                facts={view.facts}
                answers={view.answers}
                known={view.known}
                draft={
                  draftsHere.current.has(current.id)
                    ? (draftsHere.current.get(current.id) ?? undefined)
                    : query.data?.drafts.find((d) => d.requirement_id === current.id)
                }
                onDraft={(d) => draftsHere.current.set(current.id, d)}
                startedByOther={query.data?.startedByOthers.includes(current.id) ?? false}
                onDone={async () => {
                  // Move on to the step after this one, not back to the top of the list
                  // (a step that was sent back would otherwise grab focus every time).
                  const i = view.todo.findIndex((r) => r.id === current.id);
                  const after = view.todo.slice(i + 1).concat(view.todo.slice(0, i));
                  setSelectedId(after[0]?.id ?? null);
                  await query.refetch();
                }}
              />
            </BusinessOptions.Provider>
          ) : (
            <div className="rounded-2xl border border-success/30 bg-success-soft p-8 text-center animate-fade-up">
              <CheckCircle2 className="mx-auto h-10 w-10 text-success" />
              <h2 className="mt-3 text-2xl font-semibold">
                You&apos;re all <span className="font-accent">caught up.</span>
              </h2>
              <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                {view.inReview.length + view.helping.length > 0
                  ? "We're reviewing what you sent. You'll hear from us as soon as the next step is ready."
                  : view.comingUp.length > 0
                    ? "The next steps unlock as your build moves forward. We'll let you know."
                    : "Everything we need from you is done. Thank you!"}
              </p>
            </div>
          )}
        </div>

        {/* Step list */}
        <aside className="space-y-4">
          {view.todo.length > 0 && (
            <StepGroup title="To do" count={view.todo.length}>
              {view.todo.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedId(r.id)}
                  className={cn(
                    "flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors",
                    current?.id === r.id ? "bg-brand-soft text-primary" : "hover:bg-muted",
                  )}
                >
                  {r.status === "rejected" ? (
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
                  ) : (
                    <span className="mt-1 h-3 w-3 shrink-0 rounded-full border-2 border-current opacity-60" />
                  )}
                  <span className="leading-snug">{r.title}</span>
                </button>
              ))}
            </StepGroup>
          )}

          {view.helping.length > 0 && (
            <StepGroup title="We're helping you with" count={view.helping.length}>
              {view.helping.map((r) => (
                <div key={r.id} className="px-2.5 py-2 text-sm text-muted-foreground">
                  <div className="flex items-start gap-2.5">
                    <Clock className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span className="leading-snug">{r.title}</span>
                  </div>
                  <p className="mt-1 pl-6.5 text-xs">
                    You told us what&apos;s in the way. We&apos;ll come back with the next step.
                  </p>
                </div>
              ))}
            </StepGroup>
          )}

          {view.inReview.length > 0 && (
            <StepGroup title="We're reviewing" count={view.inReview.length}>
              {view.inReview.map((r) => (
                <div
                  key={r.id}
                  className="flex items-start gap-2.5 px-2.5 py-2 text-sm text-muted-foreground"
                >
                  <Hourglass className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                  <span className="leading-snug">{r.title}</span>
                </div>
              ))}
            </StepGroup>
          )}

          {view.preparing.length > 0 && (
            <StepGroup title="We're preparing for your review" count={view.preparing.length}>
              {view.preparing.map((r) => (
                <div key={r.id} className="px-2.5 py-2 text-sm text-muted-foreground">
                  <div className="flex items-start gap-2.5">
                    <Hourglass className="mt-0.5 h-4 w-4 shrink-0" />
                    <span className="leading-snug">{r.title}</span>
                  </div>
                  <p className="mt-1 pl-6.5 text-xs">
                    You&apos;ll be able to approve this once we share it.
                  </p>
                </div>
              ))}
            </StepGroup>
          )}

          {view.waitingOnUs.length > 0 && (
            <StepGroup title="Waiting on a third party" count={view.waitingOnUs.length}>
              {view.waitingOnUs.map((r) => (
                <div key={r.id} className="px-2.5 py-2 text-sm text-muted-foreground">
                  <div className="flex items-start gap-2.5">
                    <Clock className="mt-0.5 h-4 w-4 shrink-0" />
                    <span className="leading-snug">{r.title}</span>
                  </div>
                  <p className="mt-1 pl-6.5 text-xs">
                    Not waiting on you. We&apos;ll update you when it clears.
                  </p>
                </div>
              ))}
            </StepGroup>
          )}

          {view.comingUp.length > 0 && (
            <StepGroup title="Coming up" count={view.comingUp.length}>
              {(showAllComing ? view.comingUp : view.comingUp.slice(0, 4)).map((r) => (
                <div
                  key={r.id}
                  className="flex items-start gap-2.5 px-2.5 py-2 text-sm text-muted-foreground"
                >
                  <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-60" />
                  <span className="leading-snug">
                    {r.title}
                    <span className="block text-[11px]">
                      {GATE_LABELS[r.gate as GateKey]} stage
                    </span>
                  </span>
                </div>
              ))}
              {view.comingUp.length > 4 && (
                <button
                  type="button"
                  onClick={() => setShowAllComing((s) => !s)}
                  className="px-2.5 py-1.5 text-xs font-medium text-primary"
                >
                  {showAllComing ? "Show less" : `Show ${view.comingUp.length - 4} more`}
                </button>
              )}
            </StepGroup>
          )}

          {view.done.length > 0 && (
            <div className="rounded-xl border bg-card shadow-card">
              <button
                type="button"
                onClick={() => setShowDone((s) => !s)}
                className="flex w-full items-center justify-between px-4 py-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground"
              >
                <span>Done · {view.done.length}</span>
                <ChevronDown
                  className={cn("h-4 w-4 transition-transform", showDone && "rotate-180")}
                />
              </button>
              {showDone && (
                <div className="border-t px-2 py-2">
                  {view.done.map((r) => (
                    <div
                      key={r.id}
                      className="flex items-start gap-2.5 px-2.5 py-1.5 text-sm text-muted-foreground"
                    >
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                      <span className="leading-snug">{r.title}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </PortalFrame>
  );
}

function PortalFrame({ children }: { children: React.ReactNode }) {
  const { me } = Route.useRouteContext();
  return <ClientShell me={me}>{children}</ClientShell>;
}

function StepGroup({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border bg-card shadow-card">
      <div className="flex items-center justify-between px-4 pt-3 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        <span>{title}</span>
        <span>{count}</span>
      </div>
      <div className="px-2 pb-2">{children}</div>
    </div>
  );
}

const DRAFT_NOTES: Partial<Record<DraftStatus, string>> = {
  saving: "Saving…",
  saved: "Saved. You can come back to this later.",
  retrying: "Not saved, retrying…",
  secret: "Not saved: this looks like a password, code or card number. Please remove it.",
};

function DraftNote({ status }: { status: DraftStatus }) {
  const bad = status === "retrying" || status === "secret";
  return (
    <span
      role="status"
      className={cn("block text-xs", bad ? "font-medium text-danger" : "text-muted-foreground")}
    >
      {DRAFT_NOTES[status] ?? ""}
    </span>
  );
}

function StepForm({
  req,
  projectId,
  previous,
  remaining,
  facts,
  answers,
  known,
  draft,
  onDraft,
  startedByOther,
  onDone,
}: {
  req: PortalStep;
  projectId: string;
  previous?: EvidenceRow;
  remaining: number;
  facts: Map<string, string>;
  answers: Map<string, string>;
  known: TypedDetails;
  /** What this person typed earlier and hasn't sent. */
  draft: StepDraft | undefined;
  onDraft: (d: StepDraft | null) => void;
  startedByOther: boolean;
  onDone: () => Promise<void>;
}) {
  const content = clientContent(
    getRequirementContent(req.template_key, {
      description: req.description,
      fields: req.fields,
      type: req.type,
    }),
  );
  const steps = content.steps
    ? fillSteps(content.steps, { platform: facts.get("booking.platform") })
    : undefined;
  const fields = content.fields ?? [];
  const isAccess = req.type === "access";
  const isApproval = req.type === "approval";
  const usesFields = fields.length > 0 && !isAccess && !isApproval;

  // They said "I can't do this yet" and DABR replied: there's no answer to
  // correct, so the step starts fresh instead of repeating what was in the way.
  const replied = req.status === "rejected" && isStuck(previous);
  // When a step was sent back, start from what they sent last time.
  const [values, setValues] = useState<Record<string, string>>(() =>
    draft
      ? { ...draft.fields }
      : req.status === "rejected" && !replied
        ? { ...(previous?.payload?.fields ?? {}) }
        : {
            ...prefillFor(req, facts),
            ...fromEarlierAnswers(fields, answers),
            ...prefillShared(req.template_key, known),
          },
  );
  const [stuck, setStuck] = useState(draft?.stuck ?? false);
  const [notes, setNotes] = useState(() =>
    draft
      ? draft.value
      : req.status === "rejected" && !replied
        ? (previous?.payload?.value ?? "")
        : "",
  );
  const [confirmed, setConfirmed] = useState(false);
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // Long steps go one topic at a time and end with a check of all the answers.
  const pages = usesFields ? splitIntoPages(fields) : [];
  const paged = pages.length > 1;
  const [page, setPage] = useState(() => {
    if (!paged || (!draft && (req.status !== "rejected" || replied))) return 0;
    const next = firstUnfinished(pages, values);
    return next === -1 ? pages.length : next;
  });
  const onCheckPage = paged && page >= pages.length;
  const heading = useRef<HTMLHeadingElement>(null);
  function goTo(i: number) {
    setPage(i);
    setTouched(false);
    // Screen readers and keyboard users start at the top of the new page.
    window.setTimeout(() => {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 0);
  }
  function next() {
    if (Object.values(pageErrors(pages[page], values)).some(Boolean)) setTouched(true);
    else goTo(page + 1);
  }
  const saving = useDraft({
    projectId,
    requirementId: req.id,
    content: { fields: values, value: notes, stuck },
    start: draft,
    onSaved: onDraft,
  });

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const errors = usesFields
    ? Object.fromEntries(fields.map((f) => [f.key, fieldError(f, values[f.key] ?? "")]))
    : {};
  const hasErrors = Object.values(errors).some(Boolean);
  const canSubmit = stuck
    ? notes.trim().length > 0
    : usesFields
      ? !hasErrors
      : isAccess || isApproval
        ? confirmed
        : notes.trim().length > 0;

  async function submit() {
    if (paged && !stuck) {
      const missing = firstUnfinished(pages, values);
      if (missing !== -1) {
        goTo(missing);
        setTouched(true);
        return;
      }
    }
    setTouched(true);
    if (!canSubmit) return;
    setSubmitting(true);
    saving.stop();
    try {
      const kind = isAccess
        ? "access_grant"
        : isApproval
          ? "approval"
          : req.type === "file"
            ? "file"
            : "text";
      const res = await submitRequirementFn({
        data: {
          requirementId: req.id,
          projectId,
          kind,
          value: notes.trim() || (isAccess ? "Access granted" : isApproval ? "Approved" : ""),
          fields: usesFields
            ? Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()]))
            : {},
          stuck,
          lastAnswerAt: previous?.created_at ?? null,
        },
      });
      onDraft(null);
      if (res.status === "rejected") {
        const msg = res.checks.find((c) => c.result === "fail")?.message;
        toast.error("Something needs fixing", { description: msg });
      } else {
        toast.success(
          stuck
            ? "Thanks, we'll help you with this."
            : res.status === "verified"
              ? "Approved, thank you!"
              : "Sent! We'll review it shortly.",
          {
            description: remaining > 1 ? "Here's your next step." : undefined,
          },
        );
      }
      await onDone();
    } catch (err) {
      saving.resume();
      toast.error(err instanceof Error ? err.message : "Couldn't send. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        // Enter moves on, the same as pressing the main button.
        e.preventDefault();
        if (submitting) return;
        if (paged && !onCheckPage && !stuck) next();
        else void submit();
      }}
      className="rounded-2xl border bg-card shadow-raised animate-fade-up"
    >
      <div className="border-b px-6 py-5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full bg-brand-soft px-2.5 py-0.5 font-medium text-primary">
            Next step
          </span>
          {content.minutes && (
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              <Clock className="h-3.5 w-3.5" /> About {content.minutes} min
            </span>
          )}
          {req.blocks && (
            <span className="text-muted-foreground">
              · Unlocks your{" "}
              <strong className="font-medium text-foreground">
                {clientText(FEATURE_LABELS[req.blocks] ?? req.blocks)}
              </strong>
            </span>
          )}
        </div>
        <h2 className="mt-3 text-xl font-semibold tracking-tight">{req.title}</h2>
        {content.why && <p className="mt-1 text-sm text-muted-foreground">{content.why}</p>}
        <button
          type="button"
          onClick={() => askClientHelp("What is this step asking for, and why do you need it?")}
          className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
        >
          <Sparkles className="h-3.5 w-3.5" /> Not sure? Ask AI to explain this step
        </button>
      </div>

      <div className="space-y-5 px-6 py-5">
        {saving.status === "conflict" && saving.theirs && (
          <div
            role="alert"
            className="space-y-2 rounded-lg border border-warning/30 bg-warning-soft p-3.5 text-sm"
          >
            <p>You changed this step on another device. Which version do you want to keep?</p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const other = saving.theirs;
                  if (!other) return;
                  saving.resolve("theirs");
                  setValues({ ...other.fields });
                  setNotes(other.value);
                  setStuck(other.stuck);
                }}
              >
                The other device&apos;s
              </Button>
              <Button size="sm" variant="outline" onClick={() => saving.resolve("mine")}>
                What&apos;s on this page
              </Button>
            </div>
          </div>
        )}
        {startedByOther && (
          <p className="rounded-lg border border-warning/30 bg-warning-soft p-3.5 text-sm">
            Someone else at your business has started this step too. Check with them first, so you
            don&apos;t both fill it in.
          </p>
        )}
        {req.status === "rejected" && req.rejection_reason && (
          <div
            className={cn(
              "flex items-start gap-2.5 rounded-lg border p-3.5 text-sm",
              replied
                ? "border-primary/20 bg-brand-soft"
                : "border-danger/20 bg-danger-soft text-danger",
            )}
          >
            {replied ? (
              <MessageSquareReply className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <div>
              <div className="font-medium">
                {replied ? "Reply from DABR" : "This needs another look"}
              </div>
              <div className="mt-0.5 whitespace-pre-wrap opacity-90">{req.rejection_reason}</div>
            </div>
          </div>
        )}

        {isApproval && content.review && (
          <div className="rounded-lg border bg-muted/30 p-4">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-primary">
              What you&apos;re approving
            </div>
            <div className="whitespace-pre-wrap text-sm leading-relaxed">
              {content.review.split(/(https?:\/\/\S+)/g).map((part, i) =>
                /^https?:\/\//.test(part) ? (
                  <a
                    key={i}
                    href={part}
                    target="_blank"
                    rel="noreferrer"
                    className="text-primary underline"
                  >
                    {part}
                  </a>
                ) : (
                  <span key={i}>{part}</span>
                ),
              )}
            </div>
          </div>
        )}

        {isAccess && steps && !stuck && (
          <ol className="space-y-2.5">
            {steps.map((s, i) => (
              <li key={i} className="flex gap-3 text-sm">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">
                  {i + 1}
                </span>
                <span className="pt-0.5">{s}</span>
              </li>
            ))}
          </ol>
        )}

        {stuck && (
          <div className="space-y-1.5">
            <Label htmlFor="stuck-notes">What&apos;s in the way?</Label>
            <Textarea
              id="stuck-notes"
              rows={4}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Our old web company has the login and isn't replying. / We don't know which app this is."
              className={cn(touched && !notes.trim() && "border-danger")}
            />
            <p className="text-xs text-muted-foreground">
              We&apos;ll get back to you with the easiest way forward. Nothing else is held up by
              asking.
            </p>
          </div>
        )}

        {paged && !stuck && (
          <div>
            <p className="text-xs text-muted-foreground">
              {onCheckPage ? "Last step" : `Page ${page + 1} of ${pages.length}`}
            </p>
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
              <div
                className="h-full rounded-full bg-primary transition-all"
                style={{ width: `${(Math.min(page, pages.length) / pages.length) * 100}%` }}
              />
            </div>
            <h3
              ref={heading}
              tabIndex={-1}
              className="mt-4 text-lg font-semibold tracking-tight outline-none"
            >
              {onCheckPage ? "Check your answers" : pages[page].title}
            </h3>
          </div>
        )}

        {usesFields && !stuck && !onCheckPage && (
          <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
            {(paged ? pages[page].fields : fields).map((f) => (
              <div key={f.key} className={cn(!f.half && "sm:col-span-2")}>
                <FieldBlock
                  field={f}
                  value={values[f.key] ?? ""}
                  onChange={(val) => setValues((v) => ({ ...v, [f.key]: val }))}
                  error={touched ? errors[f.key] : null}
                />
              </div>
            ))}
          </div>
        )}

        {onCheckPage && !stuck && (
          <div className="divide-y rounded-lg border">
            {pages.map((p, i) => (
              <section key={i} className="px-4 py-3 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <h4 className="font-medium">{p.title}</h4>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => goTo(i)}
                    aria-label={`Change ${p.title}`}
                  >
                    Change
                  </Button>
                </div>
                <dl className="space-y-1.5">
                  {p.fields.map((f) => {
                    const lines = answerLines(f, values[f.key]);
                    return (
                      <div key={f.key}>
                        {f.label !== p.title && (
                          <dt className="text-xs text-muted-foreground">{f.label}</dt>
                        )}
                        <dd className="break-words">
                          {lines.length
                            ? lines.map((l, k) => <div key={k}>{l}</div>)
                            : "Left empty"}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              </section>
            ))}
          </div>
        )}

        {!usesFields && !isAccess && !isApproval && !stuck && (
          <div className="space-y-1.5">
            <Label htmlFor="answer">Your answer</Label>
            <Textarea
              id="answer"
              rows={5}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Type your answer, or paste links to files…"
              className={cn(touched && !notes.trim() && "border-danger")}
            />
          </div>
        )}

        {(isAccess || isApproval) && !stuck && (
          <label className="flex cursor-pointer items-start gap-3 rounded-lg border bg-muted/40 p-3.5 text-sm">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[var(--primary)]"
            />
            <span>
              {isAccess
                ? "I've added DABR with delegated access. I did not share my password."
                : "I've reviewed this and I approve it."}
            </span>
          </label>
        )}

        {(isAccess || isApproval || (usesFields && (!paged || onCheckPage))) && !stuck && (
          <div className="space-y-1.5">
            <Label htmlFor="notes" className="text-muted-foreground">
              Anything we should know? <span className="font-normal">(optional)</span>
            </Label>
            <Input
              id="notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="h-10"
            />
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/30 px-6 py-4">
        <div className="space-y-1">
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            {isAccess ? (
              <KeyRound className="h-3.5 w-3.5" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" />
            )}
            {isAccess ? "We'll test the login ourselves" : "Checked by the DABR team"}
          </span>
          <DraftNote status={saving.status} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isApproval && (
            <Button
              type="button"
              variant="ghost"
              size="lg"
              onClick={() => {
                setStuck((v) => !v);
                setTouched(false);
              }}
            >
              {stuck ? "Back to the form" : "I can't do this yet"}
            </Button>
          )}
          {paged && !stuck && page > 0 && (
            <Button type="button" variant="outline" size="lg" onClick={() => goTo(page - 1)}>
              Back
            </Button>
          )}
          <Button
            type="submit"
            disabled={submitting || (!paged && touched && !canSubmit)}
            size="lg"
            className="px-6"
          >
            {submitting ? <Loader2 className="animate-spin" /> : null}
            {stuck
              ? "Ask DABR for help"
              : isAccess
                ? "I've granted access"
                : isApproval
                  ? "Approve"
                  : paged && !onCheckPage
                    ? page === pages.length - 1
                      ? "Check answers"
                      : "Next"
                    : "Submit"}
            {!submitting && <ArrowRight />}
          </Button>
        </div>
      </div>
    </form>
  );
}

function FieldBlock({
  field: f,
  value,
  onChange,
  error,
  idPrefix = "f",
  siblings,
}: {
  field: RequirementField;
  value: string;
  onChange: (v: string) => void;
  error?: string | null;
  idPrefix?: string;
  siblings?: Array<Record<string, string>>;
}) {
  const id = `${idPrefix}-${f.key}`;
  if (f.inputType === "group") {
    return <GroupField field={f} value={value} onChange={onChange} error={error} />;
  }
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-sm">
        {f.label}
        {f.optional && <span className="ml-1 font-normal text-muted-foreground">(optional)</span>}
      </Label>
      {f.hint && <p className="-mt-0.5 text-xs text-muted-foreground">{f.hint}</p>}
      {isBusinessInput(f) ? (
        <BusinessInput id={id} field={f} value={value} onChange={onChange} siblings={siblings} />
      ) : f.inputType === "choice" && f.options?.length ? (
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={f.label}>
          {f.options.map((o) => (
            <button
              key={o}
              type="button"
              role="radio"
              aria-checked={value === o}
              onClick={() => onChange(o)}
              className={cn(
                "rounded-lg border px-3.5 py-2 text-sm transition-colors",
                value === o
                  ? "border-primary bg-brand-soft font-medium text-primary"
                  : "bg-card hover:bg-muted",
                error && !value && "border-danger",
              )}
            >
              {o}
            </button>
          ))}
        </div>
      ) : f.inputType === "textarea" ? (
        <Textarea
          id={id}
          rows={3}
          value={value}
          placeholder={f.placeholder}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={Boolean(error)}
          className={cn(error && "border-danger")}
        />
      ) : (
        <Input
          id={id}
          type={f.inputType === "url" ? "text" : f.inputType}
          inputMode={f.inputType === "url" ? "url" : undefined}
          value={value}
          placeholder={f.placeholder ?? (f.inputType === "url" ? "https://" : undefined)}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={Boolean(error)}
          className={cn("h-10", error && "border-danger")}
        />
      )}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}

/** A repeatable list: one card per entry, each with its own labelled boxes, plus "Add another". */
function GroupField({
  field: f,
  value,
  onChange,
  error,
}: {
  field: RequirementField;
  value: string;
  onChange: (v: string) => void;
  error?: string | null;
}) {
  const parsed = parseGroup(value);
  const items = parsed.length > 0 ? parsed : [{}];
  const label = f.itemLabel ?? "Entry";
  const save = (next: Array<Record<string, string>>) => onChange(JSON.stringify(next));

  return (
    <div className="space-y-3">
      <div>
        <div className="text-sm font-medium">{f.label}</div>
        {f.hint && <p className="text-xs text-muted-foreground">{f.hint}</p>}
      </div>
      {items.map((item, i) => (
        <div key={i} className="rounded-xl border bg-muted/30 p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {label} {i + 1}
            </span>
            {items.length > 1 && (
              <button
                type="button"
                onClick={() => save(items.filter((_, j) => j !== i))}
                className="text-xs font-medium text-muted-foreground hover:text-danger"
              >
                Remove
              </button>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {(f.subfields ?? []).map((sf) => {
              const subErr = error ? validateField(sf, item[sf.key] ?? "") : null;
              return (
                <div
                  key={sf.key}
                  className={cn(
                    ["textarea", "choice", "hours", "services"].includes(sf.inputType) &&
                      "sm:col-span-2",
                  )}
                >
                  <FieldBlock
                    field={sf}
                    idPrefix={`${f.key}-${i}`}
                    siblings={items.filter((_, j) => j !== i)}
                    value={item[sf.key] ?? ""}
                    error={subErr}
                    onChange={(v) =>
                      save(items.map((it, j) => (j === i ? { ...it, [sf.key]: v } : it)))
                    }
                  />
                </div>
              );
            })}
          </div>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={() => save([...items, {}])}>
        + Add another {label.toLowerCase()}
      </Button>
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}
