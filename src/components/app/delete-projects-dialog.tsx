import { useEffect, useState } from "react";
import { AlertTriangle, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { deleteProjectsFn } from "@/functions/projects";

export interface DeletableProject {
  id: string;
  name: string;
  /** How many requirements the client has already answered. */
  answered: number;
}

/**
 * Confirms before deleting onboardings. Deleting several at once, or one the
 * client has already answered, also asks you to type DELETE.
 */
export function DeleteProjectsDialog({
  projects,
  open,
  onOpenChange,
  onDeleted,
}: {
  projects: DeletableProject[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: (ids: string[]) => void;
}) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) setTyped("");
  }, [open]);

  const many = projects.length > 1;
  const answered = projects.filter((p) => p.answered > 0);
  const needsTyping = many || answered.length > 0;
  const canDelete = !busy && projects.length > 0 && (!needsTyping || typed.trim() === "DELETE");

  async function confirm() {
    if (!canDelete) return;
    setBusy(true);
    try {
      const ids = projects.map((p) => p.id);
      const res = await deleteProjectsFn({ data: { projectIds: ids } });
      toast.success(
        res.deleted === 1 ? `Deleted ${projects[0].name}` : `Deleted ${res.deleted} onboardings`,
      );
      onDeleted(ids);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't delete");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-danger-soft text-danger">
              <Trash2 className="h-4 w-4" />
            </span>
            {many ? `Delete ${projects.length} onboardings?` : `Delete ${projects[0]?.name ?? ""}?`}
          </DialogTitle>
          <DialogDescription>
            This removes the checklist, the client&apos;s answers, the checks and the history. The
            client&apos;s portal link stops working. This can&apos;t be undone.
          </DialogDescription>
        </DialogHeader>

        {many && (
          <ul className="max-h-44 space-y-1 overflow-y-auto rounded-lg border bg-muted/40 p-3 text-sm">
            {projects.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2">
                <span className="truncate">{p.name}</span>
                {p.answered > 0 && (
                  <span className="shrink-0 text-xs text-warning">{p.answered} answered</span>
                )}
              </li>
            ))}
          </ul>
        )}

        {answered.length > 0 && (
          <div className="flex gap-2 rounded-lg border border-warning/30 bg-warning-soft p-3 text-sm text-warning">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            {many
              ? `${answered.length} of these already ha${answered.length === 1 ? "s" : "ve"} answers from the client.`
              : `The client has already answered ${answered[0].answered} item${answered[0].answered === 1 ? "" : "s"}.`}
          </div>
        )}

        {needsTyping && (
          <div className="grid gap-1.5">
            <label htmlFor="confirm-delete" className="text-sm">
              Type <span className="font-mono font-semibold">DELETE</span> to confirm
            </label>
            <Input
              id="confirm-delete"
              value={typed}
              autoComplete="off"
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && confirm()}
            />
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={confirm} disabled={!canDelete}>
            {busy ? <Loader2 className="animate-spin" /> : <Trash2 />}
            {many ? `Delete ${projects.length}` : "Delete"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
