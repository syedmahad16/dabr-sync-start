import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

/** Asks for a reason before sending something back or waiving it. Replaces window.prompt. */
export function ReasonDialog({
  open,
  onOpenChange,
  mode,
  requirementTitle,
  onConfirm,
  initialValue = "",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** brief: what the client is asked to approve (a link, the rules...). */
  mode: "reject" | "waive" | "brief";
  requirementTitle: string;
  onConfirm: (reason: string) => Promise<void>;
  initialValue?: string;
}) {
  const [reason, setReason] = useState(initialValue);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) setReason(initialValue);
  }, [open, initialValue]);

  const isReject = mode === "reject";
  const isBrief = mode === "brief";

  async function submit() {
    if (!reason.trim()) return;
    setBusy(true);
    try {
      await onConfirm(reason.trim());
      onOpenChange(false);
    } catch {
      // Keep the dialog open so the reason isn't lost; the caller shows the error.
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {isBrief
              ? "Share for approval"
              : isReject
                ? "Send back to client"
                : "Waive requirement"}
          </DialogTitle>
          <DialogDescription>
            <span className="font-medium text-foreground">{requirementTitle}</span>
            <br />
            {isBrief
              ? "The client sees this above the Approve button. Paste a link to the draft (script, copy, design) and anything they should check."
              : isReject
                ? "The client sees this message in their portal, so say what's wrong and how to fix it."
                : "Waivers are logged with your name. Say why this isn't needed."}
          </DialogDescription>
        </DialogHeader>
        <Textarea
          autoFocus
          rows={4}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
          }}
          placeholder={
            isBrief
              ? "e.g. Here's the AI call script: https://docs.google.com/... Check the prices and the transfer rules."
              : isReject
                ? "e.g. We couldn't log in with the access you granted. Please add us as an Admin, not a Viewer."
                : "e.g. Client has no existing website, so there is nothing to migrate."
          }
        />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button
            onClick={submit}
            disabled={busy || !reason.trim()}
            className={isReject ? "bg-danger text-white hover:bg-danger/90" : undefined}
          >
            {busy && <Loader2 className="animate-spin" />}
            {isBrief ? "Share with client" : isReject ? "Send back" : "Waive"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
