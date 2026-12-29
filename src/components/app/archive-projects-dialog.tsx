import { useState } from "react";
import { Archive, Loader2 } from "lucide-react";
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
import { archiveProjectsFn } from "@/functions/projects";

export interface ArchivableProject {
  id: string;
  name: string;
}

/** Confirms before archiving onboardings. Nothing is deleted. */
export function ArchiveProjectsDialog({
  projects,
  open,
  onOpenChange,
  onArchived,
}: {
  projects: ArchivableProject[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onArchived: (ids: string[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const many = projects.length > 1;

  async function confirm() {
    if (busy || projects.length === 0) return;
    setBusy(true);
    try {
      const ids = projects.map((p) => p.id);
      await archiveProjectsFn({ data: { projectIds: ids } });
      toast.success(many ? `Archived ${ids.length} onboardings` : `Archived ${projects[0].name}`);
      onArchived(ids);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't archive");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Archive className="h-4 w-4" />
            </span>
            {many
              ? `Archive ${projects.length} onboardings?`
              : `Archive ${projects[0]?.name ?? ""}?`}
          </DialogTitle>
          <DialogDescription>
            {many ? "They leave" : "It leaves"} the dashboard and review queue, and the
            client&apos;s portal link stops working. Every answer and the history are kept, and you
            can restore {many ? "them" : "it"} at any time.
          </DialogDescription>
        </DialogHeader>

        {many && (
          <ul className="max-h-44 space-y-1 overflow-y-auto rounded-lg border bg-muted/40 p-3 text-sm">
            {projects.map((p) => (
              <li key={p.id} className="truncate">
                {p.name}
              </li>
            ))}
          </ul>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={confirm} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <Archive />}
            {many ? `Archive ${projects.length}` : "Archive"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
