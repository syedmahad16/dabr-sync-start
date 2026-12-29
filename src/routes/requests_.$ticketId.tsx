import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/app/auth-card";
import { Chip, ErrorBlock, LoadingBlock, timeAgo } from "@/components/app/bits";
import { ChangeList } from "@/components/app/change-lines";
import { ClientShell } from "@/components/app/client-shell";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cancelRequestFn, clientReplyFn, getClientTicketFn } from "@/functions/tickets";
import { clientPage } from "@/lib/page-access";
import { looksLikeSecret } from "@/lib/secret-check";
import { CLIENT_GROUP_LABELS, REQUEST_SECRET_WARNING, type ClientGroup } from "@/lib/tickets";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/requests_/$ticketId")({
  beforeLoad: clientPage,
  component: RequestPage,
});

const TONE: Record<ClientGroup, "brand" | "warning" | "neutral" | "success"> = {
  working: "brand",
  waiting: "warning",
  next: "neutral",
  done: "success",
};
const WHO = { you: "You", team: "Your team", dabr: "DABR" };

function RequestPage() {
  const { me } = Route.useRouteContext();
  const { ticketId } = Route.useParams();
  const queryClient = useQueryClient();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const query = useQuery({
    queryKey: ["my-request", ticketId],
    queryFn: () => getClientTicketFn({ data: { ticketId } }),
    refetchInterval: 30_000,
  });
  const t = query.data;
  const refresh = () =>
    Promise.all(
      [["my-request"], ["my-requests"], ["my-details"]].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );

  async function act(run: () => Promise<{ error: string | null }>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const res = await run();
      if (res.error) setError(res.error);
      await refresh();
      return !res.error;
    } catch {
      setError("That didn't work. Check your connection and try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function reply(e: FormEvent) {
    e.preventDefault();
    if (looksLikeSecret(body)) return setError(REQUEST_SECRET_WARNING);
    if (await act(() => clientReplyFn({ data: { ticketId, body } }))) setBody("");
  }
  async function cancel() {
    if (await act(() => cancelRequestFn({ data: { ticketId } })))
      toast.success("Request cancelled");
  }

  return (
    <ClientShell me={me}>
      <Link
        to="/requests"
        className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> All requests
      </Link>
      {query.isLoading && <LoadingBlock />}
      {query.error && <ErrorBlock error={query.error} onRetry={() => query.refetch()} />}
      {t && (
        <div className="max-w-3xl space-y-6">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight break-words">{t.title}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <Chip tone={t.cancelled ? "neutral" : TONE[t.group]}>
                {t.cancelled ? "Cancelled" : CLIENT_GROUP_LABELS[t.group]}
              </Chip>
              {t.duringOnboarding && <Chip>During onboarding</Chip>}
              <span>
                #{t.number} · sent {timeAgo(t.createdAt)}
                {t.estimate && ` · ${t.estimate}`}
                {t.wantedBy && ` · for ${t.wantedBy}`}
              </span>
            </div>
          </div>

          {t.details && <p className="whitespace-pre-wrap break-words">{t.details}</p>}
          {t.links.length > 0 && (
            <ul className="space-y-1 text-sm">
              {t.links.map((l) => (
                <li key={l}>
                  <a
                    href={l}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="break-all text-primary hover:underline"
                  >
                    {l}
                  </a>
                </li>
              ))}
            </ul>
          )}
          {t.changes.length > 0 && <ChangeList changes={t.changes} />}

          <section aria-label="Messages" className="space-y-3">
            <h2 className="text-sm font-semibold">Messages</h2>
            {t.thread.length === 0 && (
              <p className="text-sm text-muted-foreground">
                No messages yet. If we have a question, you&apos;ll see it here.
              </p>
            )}
            {t.thread.map((m) =>
              m.type === "notice" ? (
                <p key={m.key} className="text-center text-xs text-muted-foreground">
                  {m.body} · {timeAgo(m.at)}
                </p>
              ) : (
                <div key={m.key} className={cn("flex", m.who === "you" && "justify-end")}>
                  <div
                    className={cn(
                      "max-w-[88%] rounded-2xl px-4 py-2.5 text-sm",
                      m.who === "you" ? "bg-brand-soft" : "border bg-card",
                    )}
                  >
                    <div className="mb-0.5 text-xs text-muted-foreground">
                      {WHO[m.who]} · {timeAgo(m.at)}
                    </div>
                    <div className="whitespace-pre-wrap break-words">{m.body}</div>
                  </div>
                </div>
              ),
            )}
          </section>

          {!t.cancelled && (
            <form onSubmit={reply} className="space-y-2">
              <Label htmlFor="reply">
                {t.group === "waiting" ? "Your answer" : "Write a message"}
              </Label>
              <Textarea
                id="reply"
                rows={3}
                maxLength={5000}
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
              {error && <FormError>{error}</FormError>}
              <div className="flex flex-wrap justify-between gap-2">
                <Button type="submit" disabled={busy || !body.trim()}>
                  {busy && <Loader2 className="animate-spin" />} Send
                </Button>
                {t.canCancel && (
                  <Button type="button" variant="ghost" disabled={busy} onClick={cancel}>
                    Cancel this request
                  </Button>
                )}
              </div>
            </form>
          )}
        </div>
      )}
    </ClientShell>
  );
}
