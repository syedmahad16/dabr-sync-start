import { useState } from "react";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronDown,
  FilePen,
  Info,
  LifeBuoy,
  Loader2,
  MessageSquareReply,
  MoreHorizontal,
  RotateCcw,
  Undo2,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Chip, StatusBadge, timeAgo } from "@/components/app/bits";
import { StepDetailsDialog } from "@/components/app/step-details-dialog";
import { ReasonDialog } from "@/components/app/reason-dialog";
import {
  FEATURE_LABELS,
  GATE_SHORT,
  MODULE_LABELS,
  TYPE_LABELS,
  type GateKey,
  type RequirementType,
} from "@/lib/domain";
import { displayValue, getRequirementContent, parseGroup } from "@/lib/requirement-content";
import { reviewHints } from "@/lib/review-hints";
import { CHECKS_CATALOG } from "@/data/checks";
import { isStuck, type EvidenceRow, type RequirementRow, type VerificationRow } from "@/lib/types";
import { getStepDetailsFn, type StepDetails } from "@/functions/business-details";
import { sharesDetails } from "@/lib/shared-details";
import { setRequirementBriefFn, verifyRequirementFn } from "@/functions/checks";

const CHECK_LABELS = new Map(CHECKS_CATALOG.map((c) => [c.check_key, c.label]));

function LinkOrText({ v }: { v: string }) {
  return /^https?:\/\//.test(v) ? (
    <a
      href={v}
      target="_blank"
      rel="noreferrer"
      className="text-primary underline underline-offset-2"
    >
      {v}
    </a>
  ) : (
    <>{v}</>
  );
}

export function EvidenceView({
  req,
  evidence,
  facts,
}: {
  req: RequirementRow;
  evidence?: EvidenceRow;
  facts?: Map<string, string>;
}) {
  if (!evidence) return null;
  const content = getRequirementContent(req.template_key, {
    description: req.description,
    fields: req.fields,
    type: req.type,
  });
  const stuck = isStuck(evidence);
  const hints = reviewHints(
    req.template_key,
    evidence.payload?.fields ?? {},
    facts ?? new Map(),
    evidence.payload?.value,
  );
  const fields = evidence.payload?.fields ?? {};
  const value = evidence.payload?.value;
  const entries = Object.entries(fields).filter(([, v]) => v);
  const fieldFor = (k: string) => content.fields?.find((f) => f.key === k);
  const labelFor = (k: string) => fieldFor(k)?.label ?? (k === "provider" ? "Provider" : k);
  // Keep the form's order, then anything else
  const order = new Map((content.fields ?? []).map((f, i) => [f.key, i]));
  entries.sort((a, b) => (order.get(a[0]) ?? 999) - (order.get(b[0]) ?? 999));

  if (stuck) {
    return (
      <div className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-2.5 text-xs">
        <div className="mb-1.5 flex items-center justify-between text-[11px]">
          <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-wide text-danger">
            <LifeBuoy className="h-3.5 w-3.5" />{" "}
            {req.status === "submitted" ? "Client is stuck and asked for help" : "Client was stuck"}
          </span>
          <span className="text-muted-foreground">{timeAgo(evidence.created_at)}</span>
        </div>
        <p className="whitespace-pre-wrap font-medium text-foreground">{value}</p>
        {req.status === "submitted" && (
          <p className="mt-1.5 text-muted-foreground">
            Your reply puts this step back on their to-do list.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-lg border bg-muted/40 px-3 py-2.5 text-xs">
      <div className="mb-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
        <span className="font-medium uppercase tracking-wide">Client submitted</span>
        <span>{timeAgo(evidence.created_at)}</span>
      </div>
      {hints.length > 0 && (
        <ul className="mb-2 space-y-1">
          {hints.map((h, i) => (
            <li
              key={i}
              className={cn(
                "flex items-start gap-1.5 rounded-md px-2 py-1",
                h.level === "warn"
                  ? "bg-warning-soft text-foreground"
                  : "bg-card text-muted-foreground",
              )}
            >
              {h.level === "warn" ? (
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
              ) : (
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              )}
              <span>{h.text}</span>
            </li>
          ))}
        </ul>
      )}
      {evidence.kind === "access_grant" && entries.length > 0 && (
        <p className="mb-1.5 font-medium">
          Client says access is granted. Log in to confirm it works.
        </p>
      )}
      {entries.length > 0 ? (
        <dl className="grid gap-x-4 gap-y-1.5 sm:grid-cols-[minmax(0,180px)_1fr]">
          {entries.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{labelFor(k)}</dt>
              <dd className="break-words font-medium whitespace-pre-wrap">
                {fieldFor(k)?.inputType === "group" ? (
                  <div className="space-y-1.5">
                    {parseGroup(v).map((row, i) => (
                      <div key={i} className="rounded-md border bg-card px-2.5 py-1.5">
                        <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
                          {fieldFor(k)?.itemLabel ?? "Entry"} {i + 1}
                        </div>
                        {(fieldFor(k)?.subfields ?? []).map((sf) =>
                          row[sf.key] ? (
                            <div key={sf.key}>
                              <span className="font-normal text-muted-foreground">
                                {sf.label}:{" "}
                              </span>
                              <LinkOrText v={displayValue(sf, row[sf.key])} />
                            </div>
                          ) : null,
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <LinkOrText v={displayValue(fieldFor(k), v)} />
                )}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="font-medium whitespace-pre-wrap">
          {evidence.kind === "access_grant"
            ? "Client says access is granted. Log in to confirm it works."
            : evidence.kind === "approval"
              ? "Approved by client."
              : value || "—"}
        </p>
      )}
      {/* The client's own note. For access/approvals it often says what is NOT done. */}
      {(entries.length > 0 || evidence.kind === "access_grant" || evidence.kind === "approval") &&
        value &&
        !["Access granted", "Approved"].includes(value) && (
          <p className="mt-2 rounded-md border border-warning/30 bg-warning-soft px-2.5 py-1.5 whitespace-pre-wrap text-foreground">
            <span className="font-medium">Client note: </span>
            {value}
          </p>
        )}
    </div>
  );
}

/**
 * Latest result per check (input sorted newest first). Automated results older
 * than the latest submission are dropped: they judged an answer that was
 * replaced. Mahad's own results are kept.
 */
export function latestChecksFor(
  checks: VerificationRow[],
  evidence?: EvidenceRow,
): VerificationRow[] {
  const since = evidence ? new Date(evidence.created_at).getTime() - 5_000 : 0;
  const out = new Map<string, VerificationRow>();
  for (const c of checks) {
    if (out.has(c.check_key)) continue;
    if (c.verified_by === "automated" && new Date(c.created_at).getTime() < since) continue;
    out.set(c.check_key, c);
  }
  return Array.from(out.values());
}

export function ChecksView({ checks }: { checks: VerificationRow[] }) {
  if (checks.length === 0) return null;
  return (
    <ul className="space-y-1">
      {checks.map((c, i) => (
        <li key={`${c.check_key}-${i}`} className="flex items-start gap-2 text-xs">
          <span
            className={cn(
              "mt-0.5 inline-flex h-4 shrink-0 items-center rounded px-1 text-[10px] font-semibold uppercase",
              c.result === "pass" && "bg-success-soft text-success",
              c.result === "warn" && "bg-warning-soft text-warning",
              c.result === "fail" && "bg-danger-soft text-danger",
            )}
          >
            {c.result}
          </span>
          <span>
            <span className="font-medium">{CHECK_LABELS.get(c.check_key) ?? c.check_key}</span>
            <span className="text-muted-foreground"> · {c.message}</span>
            <span className="text-muted-foreground">
              {" "}
              · {c.verified_by === "automated" ? "auto" : c.verified_by}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function RequirementCard({
  req,
  evidence,
  checks,
  onChanged,
  showProject,
  defaultOpen = false,
  hideGate = false,
  facts,
}: {
  req: RequirementRow;
  evidence?: EvidenceRow;
  facts?: Map<string, string>;
  checks: VerificationRow[];
  onChanged: () => void | Promise<unknown>;
  showProject?: string;
  defaultOpen?: boolean;
  hideGate?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [dialog, setDialog] = useState<"brief" | "reject" | "reply" | "waive" | null>(null);
  // Rulebook approvals of built work need something for the client to look at.
  const needsBrief =
    req.type === "approval" &&
    req.owner === "client" &&
    Boolean(req.template_key) &&
    !req.template_key!.startsWith("core.") &&
    !(req.status === "verified" || req.status === "waived");
  const [busy, setBusy] = useState<string | null>(null);
  const [details, setDetails] = useState<StepDetails | null>(null);
  const done = req.status === "verified" || req.status === "waived";
  const submitted = req.owner === "client" && req.status === "submitted";
  const needsHelp = submitted && isStuck(evidence);
  const hasDetail = Boolean(evidence || checks.length || req.rejection_reason || req.description);
  // Latest result per check only. Rows arrive newest first, so keep the first
  // one per key, and hide results from before the latest submission (they
  // belong to an answer the client has since replaced).
  const latestChecks = latestChecksFor(checks, evidence);

  async function act(action: "verify" | "reject" | "waive" | "reopen", reason?: string) {
    setBusy(action);
    try {
      const res = await verifyRequirementFn({
        data: { requirementId: req.id, projectId: req.project_id, action, reason },
      });
      toast.success(
        action === "verify"
          ? "Verified"
          : action === "reject"
            ? needsHelp
              ? "Reply sent to client"
              : "Sent back to client"
            : action === "waive"
              ? "Waived"
              : "Reopened",
        {
          description:
            "added" in res && res.added && res.added.length > 0
              ? `${req.title}. Unlocked: ${res.added.join(", ")}`
              : req.title,
        },
      );
      await onChanged();
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed");
      return false;
    } finally {
      setBusy(null);
    }
  }

  /** Steps with hours, services or locations first show what will be saved. */
  async function verify() {
    if (!evidence || isStuck(evidence) || !sharesDetails(req.template_key))
      return void act("verify");
    setBusy("verify");
    let found: StepDetails | null;
    try {
      found = await getStepDetailsFn({
        data: { projectId: req.project_id, requirementId: req.id },
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't read the business details");
      setBusy(null);
      return;
    }
    setBusy(null);
    if (found) setDetails(found);
    else void act("verify");
  }

  return (
    <div
      className={cn(
        "rounded-lg border bg-card transition-colors",
        req.status === "submitted" && "border-warning/40",
      )}
    >
      <div className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center">
        <button
          type="button"
          onClick={() => hasDetail && setOpen((o) => !o)}
          className={cn("min-w-0 flex-1 text-left", hasDetail && "cursor-pointer")}
        >
          <div className="flex items-center gap-2">
            {hasDetail && (
              <ChevronDown
                className={cn(
                  "h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform",
                  open && "rotate-180",
                )}
              />
            )}
            <span
              className={cn(
                "text-sm font-medium",
                done && "text-muted-foreground line-through decoration-1",
              )}
            >
              {req.title}
            </span>
          </div>
          <div className={cn("mt-1.5 flex flex-wrap items-center gap-1.5", hasDetail && "pl-5.5")}>
            <StatusBadge status={req.status} owner={req.owner} />
            {showProject && <Chip tone="brand">{showProject}</Chip>}
            <Chip>{MODULE_LABELS[req.module] ?? req.module}</Chip>
            {!hideGate && <Chip>Stage: {GATE_SHORT[req.gate as GateKey] ?? req.gate}</Chip>}
            {req.blocks && (
              <Chip tone="warning">Blocks {FEATURE_LABELS[req.blocks] ?? req.blocks}</Chip>
            )}
            <span className="text-[11px] text-muted-foreground">
              {TYPE_LABELS[req.type as RequirementType] ?? req.type} ·{" "}
              {req.owner === "client" ? "Client" : "DABR team"}
              {req.source === "custom" ? " · custom question" : ""}
            </span>
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          {done ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => act("reopen")}
              disabled={Boolean(busy)}
            >
              {busy === "reopen" ? <Loader2 className="animate-spin" /> : <Undo2 />} Reopen
            </Button>
          ) : (
            <>
              {needsBrief && (
                <Button size="sm" variant="outline" onClick={() => setDialog("brief")}>
                  <FilePen /> {req.description ? "Edit what to approve" : "Share for approval"}
                </Button>
              )}
              {submitted && !needsHelp && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setDialog("reject")}
                  disabled={Boolean(busy)}
                >
                  <RotateCcw /> Send back
                </Button>
              )}
              {needsHelp ? (
                <Button size="sm" onClick={() => setDialog("reply")} disabled={Boolean(busy)}>
                  <MessageSquareReply /> Reply and return to client
                </Button>
              ) : (
                <Button
                  size="sm"
                  onClick={verify}
                  disabled={Boolean(busy)}
                  variant={
                    req.status === "submitted" || req.owner === "internal" ? "default" : "outline"
                  }
                  className={cn(
                    (req.status === "submitted" || req.owner === "internal") &&
                      "bg-success text-white hover:bg-success/90",
                  )}
                >
                  {busy === "verify" ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Mark
                  reviewed
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    disabled={Boolean(busy)}
                    aria-label={`More actions for ${req.title}`}
                  >
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {needsHelp && (
                    <DropdownMenuItem onSelect={() => act("verify")}>
                      <CheckCircle2 /> Mark reviewed without a reply
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onSelect={() => setDialog("waive")}>
                    <Ban /> Waive…
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
        </div>
      </div>

      {req.waiver_reason && req.status === "waived" && (
        <p className="mx-3.5 mb-3 whitespace-pre-wrap rounded-md bg-muted px-3 py-2 text-xs">
          <span className="font-medium">Waived by {req.waived_by ?? "Mahad"}:</span>{" "}
          {req.waiver_reason}
        </p>
      )}

      {open && hasDetail && (
        <div className="space-y-3 border-t px-3.5 py-3 animate-fade-in">
          {req.rejection_reason && req.status === "rejected" && (
            <div className="flex items-start gap-2 rounded-md bg-danger-soft px-3 py-2 text-xs text-danger">
              <RotateCcw className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                <span className="font-medium">
                  {isStuck(evidence) ? "Your reply:" : "Sent back:"}
                </span>{" "}
                {req.rejection_reason}
              </span>
            </div>
          )}
          {req.description && req.type === "approval" && req.template_key && (
            <div className="rounded-md border px-3 py-2 text-xs">
              <span className="font-medium">Client approves: </span>
              <span className="whitespace-pre-wrap text-muted-foreground">{req.description}</span>
            </div>
          )}
          <EvidenceView req={req} evidence={evidence} facts={facts} />
          <ChecksView checks={latestChecks} />
        </div>
      )}

      {(dialog === "reject" || dialog === "reply" || dialog === "waive") && (
        <ReasonDialog
          open
          onOpenChange={(o) => !o && setDialog(null)}
          mode={dialog}
          requirementTitle={req.title}
          onConfirm={async (reason) => {
            // act() shows the error; throwing keeps the dialog and its text open.
            if (!(await act(dialog === "waive" ? "waive" : "reject", reason)))
              throw new Error("Not saved");
          }}
        />
      )}

      {details && (
        <StepDetailsDialog
          title={req.title}
          details={details}
          onClose={() => setDetails(null)}
          onSaved={async () => {
            setDetails(null);
            await act("verify");
          }}
        />
      )}

      {dialog === "brief" && (
        <ReasonDialog
          open
          onOpenChange={(o) => !o && setDialog(null)}
          mode="brief"
          requirementTitle={req.title}
          initialValue={req.description ?? ""}
          onConfirm={async (text) => {
            try {
              await setRequirementBriefFn({
                data: { requirementId: req.id, projectId: req.project_id, description: text },
              });
              toast.success("Shared with the client for approval", { description: req.title });
              await onChanged();
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "Couldn't save");
              throw err;
            }
          }}
        />
      )}
    </div>
  );
}
