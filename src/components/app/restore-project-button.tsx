import { useState } from "react";
import { ArchiveRestore, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { restoreProjectsFn } from "@/functions/projects";

/** Brings an archived onboarding back, with every answer and its history. */
export function RestoreProjectButton({
  project,
  onRestored,
}: {
  project: { id: string; name: string };
  onRestored: () => void;
}) {
  const [busy, setBusy] = useState(false);

  async function restore() {
    setBusy(true);
    try {
      await restoreProjectsFn({ data: { projectIds: [project.id] } });
      toast.success(`Restored ${project.name}`);
      onRestored();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't restore");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button variant="outline" size="sm" onClick={restore} disabled={busy}>
      {busy ? <Loader2 className="animate-spin" /> : <ArchiveRestore />} Restore
    </Button>
  );
}
