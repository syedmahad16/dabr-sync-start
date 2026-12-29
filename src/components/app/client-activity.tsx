import { useState } from "react";
import { Loader2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Panel, timeAgo } from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { undoChangeFn, type ActivityItem } from "@/functions/business-details";
import { describeChange, describeDetail, DETAIL_LABELS } from "@/lib/business-details";
import { humanize } from "@/lib/domain";

type Change = Extract<ActivityItem, { type: "change" }>;

/** Project events and changes to business details in one list, newest first. */
export function ClientActivity({
  items,
  serviceNames,
  onChanged,
}: {
  items: ActivityItem[];
  serviceNames: ReadonlyMap<string, string>;
  onChanged: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState<number | null>(null);
  const [conflict, setConflict] = useState<{
    change: Change;
    current: string[];
    restores: string[];
  } | null>(null);

  async function undo(change: Change, force = false) {
    setBusy(change.versionId);
    try {
      const res = await undoChangeFn({ data: { versionId: change.versionId, force } });
      if (res.status === "conflict") {
        const lines = (json: string) => describeDetail(change.kind, JSON.parse(json), serviceNames);
        setConflict({ change, current: lines(res.current), restores: lines(res.restores) });
        return;
      }
      setConflict(null);
      toast.success(res.status === "saved" ? "Change undone" : "It already has that value");
      await onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't undo");
    } finally {
      setBusy(null);
    }
  }

  if (items.length === 0)
    return (
      <Panel>
        <p className="text-sm text-muted-foreground">No activity recorded yet.</p>
      </Panel>
    );

  return (
    <Panel bodyClassName="p-0">
      <ol className="divide-y">
        {items.map((a) => (
          <li key={a.key} className="flex items-start justify-between gap-4 px-5 py-3 text-sm">
            <div className="min-w-0">
              <span className="font-medium">{a.actor === "client" ? "Client" : a.actor}</span>{" "}
              {a.type === "event" ? (
                <>
                  <span className="text-muted-foreground">{humanize(a.event).toLowerCase()}</span>
                  {a.title && <span> · {a.title}</span>}
                  <span className="text-muted-foreground"> · {a.project}</span>
                  {a.reason && (
                    <div className="mt-0.5 text-xs text-muted-foreground">“{a.reason}”</div>
                  )}
                </>
              ) : (
                <ChangeText change={a} serviceNames={serviceNames} />
              )}
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1 text-xs text-muted-foreground">
              <time dateTime={a.at} title={new Date(a.at).toLocaleString()}>
                {timeAgo(a.at)}
              </time>
              {a.type === "change" && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy !== null}
                  onClick={() => undo(a)}
                  aria-label={`Undo ${DETAIL_LABELS[a.kind]} change`}
                >
                  {busy === a.versionId ? <Loader2 className="animate-spin" /> : <Undo2 />} Undo
                </Button>
              )}
            </div>
          </li>
        ))}
      </ol>

      {conflict && (
        <Dialog open onOpenChange={(o) => !o && busy === null && setConflict(null)}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>This was changed again since</DialogTitle>
              <DialogDescription>
                Undoing the older change replaces the value that&apos;s live now.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 text-sm sm:grid-cols-2">
              <ValueBox title="Live now" lines={conflict.current} />
              <ValueBox title="Would become" lines={conflict.restores} />
            </div>
            <DialogFooter>
              <Button variant="outline" disabled={busy !== null} onClick={() => setConflict(null)}>
                Keep what&apos;s live
              </Button>
              <Button disabled={busy !== null} onClick={() => undo(conflict.change, true)}>
                {busy !== null && <Loader2 className="animate-spin" />} Undo anyway
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </Panel>
  );
}

function ValueBox({ title, lines }: { title: string; lines: string[] }) {
  return (
    <div className="rounded-lg border p-3">
      <div className="mb-1 text-xs font-semibold text-muted-foreground">{title}</div>
      {lines.map((l, i) => (
        <div key={i}>{l}</div>
      ))}
    </div>
  );
}

function ChangeText({
  change: a,
  serviceNames,
}: {
  change: Change;
  serviceNames: ReadonlyMap<string, string>;
}) {
  const before: unknown = JSON.parse(a.before);
  const diff = describeChange(a.kind, before, JSON.parse(a.after), serviceNames);
  return (
    <>
      <span className="text-muted-foreground">
        {a.isUndo ? "undid a change to" : before === null ? "added" : "changed"}{" "}
        {DETAIL_LABELS[a.kind]}
      </span>
      {a.subject && <span> · {a.subject}</span>}
      <div className="mt-0.5 space-y-0.5 text-xs text-muted-foreground">
        {before !== null &&
          diff.before.map((l) => (
            <div key={`b${l}`}>
              <del>{l}</del>
            </div>
          ))}
        {diff.after.map((l) => (
          <div key={`a${l}`} className="text-foreground">
            {l}
          </div>
        ))}
      </div>
    </>
  );
}
