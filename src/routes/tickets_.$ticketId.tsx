import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowLeft, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageHeader } from "@/components/app/app-shell";
import { FormError } from "@/components/app/auth-card";
import { Chip, ErrorBlock, LoadingBlock, Panel, timeAgo } from "@/components/app/bits";
import { ChangeList } from "@/components/app/change-lines";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  addNoteFn,
  getStaffTicketFn,
  moveTicketFn,
  planTicketFn,
  revertTicketFn,
  staffReplyFn,
  type FinishResult,
  type StaffTicketDetail,
} from "@/functions/tickets";
import { staffPage } from "@/lib/page-access";
import {
  canMove,
  DEFAULT_ESTIMATE,
  isOpenTicket,
  SIZE_LABELS,
  STAFF_STATUS_LABELS,
  TICKET_SIZES,
  type TicketSize,
  type TicketStatus,
} from "@/lib/tickets";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/tickets_/$ticketId")({
  beforeLoad: staffPage,
  component: TicketPage,
});

type Result = { error: string | null };

function TicketPage() {
  const { ticketId } = Route.useParams();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["ticket", ticketId],
    queryFn: () => getStaffTicketFn({ data: { ticketId } }),
    refetchInterval: 60_000,
  });
  const [busy, setBusy] = useState(false);
  const t = query.data;

  /** Runs one action, shows what went wrong, and always reloads the latest. */
  async function act<T extends Result>(run: () => Promise<T>, done?: string): Promise<T | null> {
    setBusy(true);
    try {
      const res = await run();
      if (res.error) toast.error(res.error);
      else if (done) toast.success(done);
      await Promise.all(
        [["ticket", ticketId], ["tickets"], ["client-record"]].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
      return res;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn't work");
      return null;
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell>
      <Link
        to="/tickets"
        className="mb-4 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> All requests
      </Link>
      {query.isLoading && <LoadingBlock />}
      {query.error && <ErrorBlock error={query.error} onRetry={() => query.refetch()} />}
      {t && (
        <>
          <PageHeader
            title={t.title}
            description={
              <>
                <Link
                  to="/clients/$clientId"
                  params={{ clientId: t.clientId }}
                  className="font-medium text-primary hover:underline"
                >
                  {t.clientName}
                </Link>{" "}
                #{t.number} · from {t.createdBy} · {timeAgo(t.createdAt)}
              </>
            }
          />
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="space-y-5">
              {(t.details || t.links.length > 0) && (
                <Panel>
                  {t.details && (
                    <p className="whitespace-pre-wrap break-words text-sm">{t.details}</p>
                  )}
                  {t.links.map((l) => (
                    <a
                      key={l}
                      href={l}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 block break-all text-sm text-primary hover:underline"
                    >
                      {l}
                    </a>
                  ))}
                </Panel>
              )}
              {t.changes.length > 0 && <ChangeList changes={t.changes} />}
              <Messages ticket={t} busy={busy} act={act} />
              <Notes ticket={t} busy={busy} act={act} />
            </div>
            <div className="space-y-5">
              <Plan
                key={`${t.status}:${t.size}:${t.estimateDays}`}
                ticket={t}
                busy={busy}
                act={act}
              />
              <Finish ticket={t} busy={busy} act={act} />
              <Panel title="History">
                <ol className="space-y-1.5 text-xs">
                  {t.events.map((e) => (
                    <li key={e.id}>
                      {eventText(e)}{" "}
                      <span className="text-muted-foreground">
                        · {e.actor} · {timeAgo(e.at)}
                      </span>
                    </li>
                  ))}
                </ol>
              </Panel>
            </div>
          </div>
        </>
      )}
    </AppShell>
  );
}

function eventText(e: StaffTicketDetail["events"][number]): string {
  if (e.type === "status") return STAFF_STATUS_LABELS[e.to as TicketStatus] ?? String(e.to);
  if (e.type === "estimate") return `Estimate ${e.from} → ${e.to} days`;
  if (e.type === "size")
    return `Size ${SIZE_LABELS[e.from as TicketSize]} → ${SIZE_LABELS[e.to as TicketSize]}`;
  if (e.type === "order") return `Moved from place ${e.from} to ${e.to} in the queue`;
  return "Change undone";
}

interface PartProps {
  ticket: StaffTicketDetail;
  busy: boolean;
  act: <T extends Result>(run: () => Promise<T>, done?: string) => Promise<T | null>;
}

function Plan({ ticket: t, busy, act }: PartProps) {
  const isNew = t.status === "submitted";
  const [size, setSize] = useState<TicketSize>(t.size);
  const [days, setDays] = useState(String(t.estimateDays));
  const estimateDays = Number(days);
  const valid = Number.isInteger(estimateDays) && estimateDays >= 1 && estimateDays <= 60;
  const open = isOpenTicket(t.status);
  const c = t.clock;

  return (
    <Panel title={STAFF_STATUS_LABELS[t.status]}>
      <div className="mb-3 flex flex-wrap gap-1.5 empty:hidden">
        {t.kind === "detail_change" && <Chip tone="info">Detail change</Chip>}
        {t.duringOnboarding && <Chip>During onboarding</Chip>}
        {t.wantedBy && <Chip tone="brand">For {t.wantedBy}</Chip>}
        {t.needsReply && <Chip tone="warning">Client replied</Chip>}
      </div>
      <dl className="grid grid-cols-2 gap-y-1 text-sm">
        <dt className="text-muted-foreground">First response</dt>
        <dd className="text-right">
          {c.responded ? c.firstResponse : `waiting ${c.firstResponse}`}
        </dd>
        <dt className="text-muted-foreground">Time worked</dt>
        <dd className="text-right">{c.worked}</dd>
        {open && !isNew && (
          <>
            <dt className="text-muted-foreground">{c.overdue ? "Over estimate" : "Left"}</dt>
            <dd className={cn("text-right font-medium", c.overdue && "text-danger")}>{c.left}</dd>
          </>
        )}
      </dl>
      {open && (
        <form
          className="mt-4 space-y-3 border-t pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            void act(
              () => planTicketFn({ data: { ticketId: t.id, size, estimateDays, accept: isNew } }),
              isNew ? "Accepted" : "Saved",
            );
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="tk-size">Size</Label>
              <select
                id="tk-size"
                value={size}
                onChange={(e) => {
                  const next = e.target.value as TicketSize;
                  setSize(next);
                  setDays(String(DEFAULT_ESTIMATE[next]));
                }}
                className="h-9 w-full rounded-md border bg-card px-2 text-sm"
              >
                {TICKET_SIZES.map((s) => (
                  <option key={s} value={s}>
                    {SIZE_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tk-days">Business days</Label>
              <Input
                id="tk-days"
                type="number"
                min={1}
                max={60}
                value={days}
                onChange={(e) => setDays(e.target.value)}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            {size === "quick"
              ? "Quick jobs start straight away and don't use a slot."
              : "The client sees the estimate, and is told when it changes. They never see the size or the clock."}
          </p>
          <Button
            type="submit"
            className="w-full"
            variant={isNew ? "default" : "outline"}
            disabled={
              busy || !valid || (!isNew && size === t.size && estimateDays === t.estimateDays)
            }
          >
            {isNew ? "Accept" : "Save"}
          </Button>
        </form>
      )}
    </Panel>
  );
}

function Finish({ ticket: t, busy, act }: PartProps) {
  const isChange = t.kind === "detail_change";
  const [ticked, setTicked] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [conflict, setConflict] = useState<{
    items: FinishResult["conflicts"];
    undo: boolean;
  } | null>(null);
  const can = (to: TicketStatus) => canMove(t.status, to, "staff", t.kind);

  const move = (to: TicketStatus, done?: string) =>
    act(() => moveTicketFn({ data: { ticketId: t.id, to } }), done);

  async function finishChange(undo: boolean, force = false) {
    const res = await act<FinishResult>(() =>
      undo
        ? revertTicketFn({ data: { ticketId: t.id, force } })
        : moveTicketFn({ data: { ticketId: t.id, to: "done", confirmed: ticked, force } }),
    );
    if (!res || res.error) return;
    if (res.conflicts.length) return setConflict({ items: res.conflicts, undo });
    setConflict(null);
    toast.success(undo ? "The old details are back" : "Done. The new details are live.");
  }

  if (t.status === "cancelled") return null;
  if (isChange && t.status === "done" && !t.canRevert) return null;
  return (
    <Panel bodyClassName="space-y-3">
      {can("done") && isChange && (
        <label className="flex items-start gap-2 text-sm">
          <Checkbox
            className="mt-0.5"
            checked={ticked}
            onCheckedChange={(v) => setTicked(v === true)}
          />
          I made this change in the client&apos;s system
        </label>
      )}
      {can("done") && (
        <Button
          className="w-full"
          disabled={busy || (isChange && !ticked)}
          onClick={() => (isChange ? finishChange(false) : move("done", "Done"))}
        >
          Mark done
        </Button>
      )}
      {t.status === "waiting_on_client" && (
        <Button className="w-full" variant="outline" disabled={busy} onClick={() => move("queued")}>
          Carry on without an answer
        </Button>
      )}
      {t.status === "in_progress" && (
        <Button
          className="w-full"
          variant="outline"
          disabled={busy}
          onClick={() => move("queued", "Moved to the end of the queue")}
        >
          Put back in the queue
        </Button>
      )}
      {t.status === "done" && can("queued") && (
        <Button
          className="w-full"
          variant="outline"
          disabled={busy}
          onClick={() => move("queued", "Reopened")}
        >
          Reopen
        </Button>
      )}
      {t.canRevert && (
        <Button
          className="w-full"
          variant="outline"
          disabled={busy}
          onClick={() => finishChange(true)}
        >
          Undo this change
        </Button>
      )}
      {can("cancelled") && (
        <Button
          className="w-full"
          variant="ghost"
          disabled={busy}
          onClick={() => setCancelling(true)}
        >
          Cancel request
        </Button>
      )}

      {cancelling && (
        <Dialog open onOpenChange={(o) => !o && setCancelling(false)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Cancel this request?</DialogTitle>
              <DialogDescription>
                It can&apos;t be reopened. The client sees it as cancelled, so send them a message
                first if they don&apos;t know why.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCancelling(false)}>
                Keep it
              </Button>
              <Button
                disabled={busy}
                className="bg-danger text-white hover:bg-danger/90"
                onClick={async () => {
                  await move("cancelled", "Cancelled");
                  setCancelling(false);
                }}
              >
                Cancel request
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {conflict && (
        <Dialog open onOpenChange={(o) => !o && !busy && setConflict(null)}>
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>
                {conflict.undo
                  ? "This was changed again since"
                  : "The live details moved in the meantime"}
              </DialogTitle>
              <DialogDescription>
                {conflict.undo
                  ? "Undoing it replaces what's live now."
                  : "They're no longer what the client was looking at. Going ahead replaces what's live now with what they asked for."}
              </DialogDescription>
            </DialogHeader>
            {conflict.items.map((c) => (
              <div key={c.title} className="rounded-lg border p-3 text-sm">
                <div className="font-medium">{c.title}</div>
                <div className="mt-1 text-xs font-semibold text-muted-foreground">Live now</div>
                {c.current.map((l, i) => (
                  <div key={i}>{l}</div>
                ))}
              </div>
            ))}
            <DialogFooter>
              <Button variant="outline" disabled={busy} onClick={() => setConflict(null)}>
                Keep what&apos;s live
              </Button>
              <Button disabled={busy} onClick={() => finishChange(conflict.undo, true)}>
                Replace it
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </Panel>
  );
}

function Messages({ ticket: t, busy, act }: PartProps) {
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  async function send(wait: boolean) {
    setError(null);
    const res = await act(() => staffReplyFn({ data: { ticketId: t.id, body, wait } }));
    if (res?.error) setError(res.error);
    else if (res) setBody("");
  }
  return (
    <Panel title="Messages" description="The client sees these.">
      <div className="space-y-3">
        {t.messages.map((m) => (
          <div
            key={m.id}
            className={cn(
              "rounded-xl px-4 py-2.5 text-sm",
              m.fromStaff ? "ml-8 bg-brand-soft" : "mr-8 bg-muted",
            )}
          >
            <div className="mb-0.5 text-xs text-muted-foreground">
              {m.author} · {timeAgo(m.at)}
            </div>
            <div className="whitespace-pre-wrap break-words">{m.body}</div>
          </div>
        ))}
        <Textarea
          rows={3}
          maxLength={5000}
          value={body}
          aria-label="Message to the client"
          placeholder={`Message ${t.clientName}`}
          onChange={(e) => setBody(e.target.value)}
        />
        {error && <FormError>{error}</FormError>}
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy || !body.trim()} onClick={() => send(false)}>
            {busy && <Loader2 className="animate-spin" />} Send
          </Button>
          {canMove(t.status, "waiting_on_client", "staff", t.kind) && (
            <Button variant="outline" disabled={busy || !body.trim()} onClick={() => send(true)}>
              Send and wait for their answer
            </Button>
          )}
        </div>
      </div>
    </Panel>
  );
}

function Notes({ ticket: t, busy, act }: PartProps) {
  const [body, setBody] = useState("");
  return (
    <Panel
      className="border-dashed"
      title={
        <span className="flex items-center gap-1.5">
          <Lock className="h-3.5 w-3.5" /> Internal notes
        </span>
      }
      description="Only DABR sees these."
    >
      <div className="space-y-3">
        {t.notes.map((n) => (
          <div key={n.id} className="text-sm">
            <div className="text-xs text-muted-foreground">
              {n.author} · {timeAgo(n.at)}
            </div>
            <div className="whitespace-pre-wrap break-words">{n.body}</div>
          </div>
        ))}
        <Textarea
          rows={2}
          maxLength={5000}
          value={body}
          aria-label="Internal note"
          onChange={(e) => setBody(e.target.value)}
        />
        <Button
          size="sm"
          variant="outline"
          disabled={busy || !body.trim()}
          onClick={async () => {
            const res = await act(() => addNoteFn({ data: { ticketId: t.id, body } }));
            if (res && !res.error) setBody("");
          }}
        >
          Add note
        </Button>
      </div>
    </Panel>
  );
}
