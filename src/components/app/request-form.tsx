import { useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { FormError } from "@/components/app/auth-card";
import { Button } from "@/components/ui/button";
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
import { createRequestFn } from "@/functions/tickets";
import { looksLikeSecret } from "@/lib/secret-check";
import { REQUEST_SECRET_WARNING } from "@/lib/tickets";

/** One short form. Only the first line is required. */
export function RequestForm({
  clientId,
  onClose,
  onSent,
}: {
  clientId: string;
  onClose: () => void;
  onSent: () => Promise<unknown>;
}) {
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [links, setLinks] = useState("");
  const [wantedBy, setWantedBy] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    // Checked here so it never leaves this device, and again on the server.
    if ([title, details, links, `${title}\n${details}`].some(looksLikeSecret))
      return setError(REQUEST_SECRET_WARNING);
    setBusy(true);
    try {
      const res = await createRequestFn({
        data: {
          clientId,
          title,
          details,
          links: links.split(/\s+/).filter(Boolean),
          wantedBy: wantedBy || null,
        },
      });
      if (res.error) return setError(res.error);
      await onSent();
      onClose();
    } catch {
      setError("That didn't send. Check your connection and try again; your text is still here.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        className="max-h-[92vh] overflow-y-auto sm:max-w-lg"
        // A stray tap outside must not throw away what they typed.
        onInteractOutside={(e) => e.preventDefault()}
      >
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>New request</DialogTitle>
            <DialogDescription>
              Most requests take one to two business days once we start. One request per change
              works best.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="rq-title">What do you need?</Label>
            <Input
              id="rq-title"
              autoFocus
              required
              maxLength={160}
              value={title}
              placeholder="e.g. Add our new team photo to the About page"
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rq-details">Any details? (optional)</Label>
            <Textarea
              id="rq-details"
              rows={4}
              maxLength={5000}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rq-links">Links to photos, files or pages (optional)</Label>
            <Textarea
              id="rq-links"
              rows={2}
              value={links}
              placeholder="One per line"
              onChange={(e) => setLinks(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rq-date">Is there a date it&apos;s for? (optional)</Label>
            <Input
              id="rq-date"
              type="date"
              className="w-44"
              value={wantedBy}
              onChange={(e) => setWantedBy(e.target.value)}
            />
          </div>
          {error && <FormError>{error}</FormError>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !title.trim()}>
              {busy && <Loader2 className="animate-spin" />} Send request
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
