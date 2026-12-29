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

const TEXT = {
  brief: {
    title: "Share for approval",
    description:
      "The client sees this above the Approve button. Paste a link to the draft (script, copy, design) and anything they should check.",
    placeholder:
      "e.g. Here's the AI call script: https://docs.google.com/... Check the prices and the transfer rules.",
    confirm: "Share with client",
  },
  reject: {
    title: "Send back to client",
    description:
      "The client sees this message in their portal, so say what's wrong and how to fix it.",
    placeholder:
      "e.g. We couldn't log in with the access you granted. Please add us as an Admin, not a Viewer.",
    confirm: "Send back",
  },
  reply: {
    title: "Reply and return to client",
    description:
      "The client sees your reply on this step, and it goes back on their to-do list so they can finish it.",
    placeholder:
      "e.g. No problem, we'll ask your old web company for you. Just send us their email address here.",
    confirm: "Reply and return",
  },
  waive: {
    title: "Waive requirement",
    description: "Waivers are logged with your name. Say why this isn't needed.",
    placeholder: "e.g. Client has no existing website, so there is nothing to migrate.",
    confirm: "Waive",
  },
} as const;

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
  /**
   * brief: what the client is asked to approve (a link, the rules...).
   * reply: answers a client who said they can't do the step yet.
   */
  mode: "reject" | "waive" | "brief" | "reply";
  requirementTitle: string;
  onConfirm: (reason: string) => Promise<void>;
  initialValue?: string;
}) {
  const [reason, setReason] = useState(initialValue);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) setReason(initialValue);
  }, [open, initialValue]);

  const text = TEXT[mode];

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
          <DialogTitle>{text.title}</DialogTitle>
          <DialogDescription>
            <span className="font-medium text-foreground">{requirementTitle}</span>
            <br />
            {text.description}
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
          aria-label={text.title}
          placeholder={text.placeholder}
        />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button
            onClick={submit}
            disabled={busy || !reason.trim()}
            className={mode === "reject" ? "bg-danger text-white hover:bg-danger/90" : undefined}
          >
            {busy && <Loader2 className="animate-spin" />}
            {text.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
