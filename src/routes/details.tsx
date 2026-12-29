import { createFileRoute, Link, useBlocker } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/app/auth-card";
import { Chip, ErrorBlock, LoadingBlock } from "@/components/app/bits";
import { BusinessDetails } from "@/components/app/business-details";
import { ChangeList } from "@/components/app/change-lines";
import { ClientPicker, ClientShell } from "@/components/app/client-shell";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { SaveDetailInput } from "@/functions/business-details";
import { getClientDetailsFn, requestDetailChangeFn } from "@/functions/tickets";
import { addEdit, withEdits, type DetailEdit, type DetailEdits } from "@/lib/detail-edits";
import { chosenClient, clientPage, clientSearch } from "@/lib/page-access";
import { changeLines, type DetailChange } from "@/lib/ticket-view";

export const Route = createFileRoute("/details")({
  validateSearch: clientSearch,
  beforeLoad: clientPage,
  component: DetailsPage,
});

const NO_EDITS: DetailEdits = new Map();

function DetailsPage() {
  const { me } = Route.useRouteContext();
  const navigate = Route.useNavigate();
  const clientId = chosenClient(me, Route.useSearch().client);
  return (
    <ClientShell me={me}>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Business details</h1>
          <p className="mt-2 max-w-xl text-muted-foreground">
            What your website and AI are set up with. Change anything that&apos;s out of date, then
            send it to us. It goes live once we&apos;ve updated everything.
          </p>
        </div>
        <ClientPicker
          me={me}
          clientId={clientId}
          onChange={(client) => navigate({ search: { client } })}
        />
      </div>
      <Details key={clientId} clientId={clientId} />
    </ClientShell>
  );
}

function Details({ clientId }: { clientId: string }) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["my-details", clientId],
    queryFn: () => getClientDetailsFn({ data: { clientId } }),
  });
  const [edits, setEdits] = useState<DetailEdits>(NO_EDITS);
  const [checking, setChecking] = useState(false);
  const blocker = useBlocker({
    shouldBlockFn: () => edits.size > 0,
    enableBeforeUnload: () => edits.size > 0,
    withResolver: true,
  });
  const shown = useMemo(() => query.data && withEdits(query.data, edits), [query.data, edits]);
  const requested = useMemo(
    () => new Map((query.data?.requested ?? []).map((r) => [r.key, r.ticketId])),
    [query.data],
  );
  const lines = useMemo(() => {
    if (!shown) return [];
    const names = new Map(
      [...shown.locations, ...shown.services].map((x) => [x.id, x.name] as const),
    );
    return changeLines(
      Array.from(edits.values(), (e): DetailChange => ({
        kind: e.kind,
        id: e.id,
        subject: names.get(e.id) ?? "",
        before: e.expected,
        after: e.value,
      })),
      names,
    );
  }, [edits, shown]);

  if (query.isLoading) return <LoadingBlock />;
  if (query.error) return <ErrorBlock error={query.error} onRetry={() => query.refetch()} />;
  if (!shown) return null;

  const save = async (data: SaveDetailInput) => {
    const res = addEdit(edits, {
      kind: data.kind as DetailEdit["kind"],
      id: data.id,
      value: data.value,
      expected: data.expected,
    });
    setEdits(res.edits);
    return { error: res.error };
  };
  const isNew = shown.requested.filter((r) => r.newName);

  return (
    <>
      {isNew.length > 0 && (
        <p className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          Being added:
          {isNew.map((r) => (
            <Link key={r.key} to="/requests/$ticketId" params={{ ticketId: r.ticketId }}>
              <Chip tone="info">{r.newName}</Chip>
            </Link>
          ))}
        </p>
      )}
      <BusinessDetails
        record={shown}
        onSaved={async () => {}}
        clientMode={{ save, requested, unsent: new Set(edits.keys()) }}
      />
      {edits.size > 0 && (
        <div className="sticky bottom-4 z-20 mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary bg-card p-4 shadow-raised">
          <p className="text-sm">
            <span className="font-semibold">
              {edits.size} {edits.size === 1 ? "change" : "changes"} not sent yet.
            </span>{" "}
            Nothing is different until you send {edits.size === 1 ? "it" : "them"}.
          </p>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setEdits(NO_EDITS)}>
              Discard
            </Button>
            <Button onClick={() => setChecking(true)}>Check and send</Button>
          </div>
        </div>
      )}
      {checking && (
        <SendDialog
          clientId={clientId}
          edits={edits}
          lines={lines}
          onClose={() => setChecking(false)}
          onSent={async () => {
            setEdits(NO_EDITS);
            setChecking(false);
            toast.success("Sent to DABR. Follow it under Requests.");
            await Promise.all([
              queryClient.invalidateQueries({ queryKey: ["my-details"] }),
              queryClient.invalidateQueries({ queryKey: ["my-requests"] }),
            ]);
          }}
        />
      )}
      {blocker.status === "blocked" && (
        <Dialog open onOpenChange={(o) => !o && blocker.reset()}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Leave without sending?</DialogTitle>
              <DialogDescription>
                Your changes haven&apos;t been sent to DABR yet.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => blocker.proceed()}>
                Leave and discard
              </Button>
              <Button onClick={() => blocker.reset()}>Stay here</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

function SendDialog({
  clientId,
  edits,
  lines,
  onClose,
  onSent,
}: {
  clientId: string;
  edits: DetailEdits;
  lines: ReturnType<typeof changeLines>;
  onClose: () => void;
  onSent: () => Promise<unknown>;
}) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const res = await requestDetailChangeFn({
        data: {
          clientId,
          note,
          edits: Array.from(edits.values(), (e) => ({
            kind: e.kind,
            id: e.id,
            value: JSON.stringify(e.value),
            expected: JSON.stringify(e.expected ?? null),
          })),
        },
      });
      if (res.error) setError(res.error);
      else await onSent();
    } catch {
      setError("That didn't send. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Send this change to DABR</DialogTitle>
          <DialogDescription>
            Check it&apos;s right. What you have now stays in place until we finish it.
          </DialogDescription>
        </DialogHeader>
        <ChangeList changes={lines} />
        <div className="space-y-1.5">
          <Label htmlFor="dc-note">Anything we should know? (optional)</Label>
          <Textarea
            id="dc-note"
            rows={2}
            maxLength={2000}
            value={note}
            placeholder="e.g. From Monday"
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        {error && <FormError>{error}</FormError>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Keep editing
          </Button>
          <Button onClick={send} disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} Send to DABR
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
