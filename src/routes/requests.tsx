import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronRight, Plus } from "lucide-react";
import { toast } from "sonner";
import { Chip, ErrorBlock, LoadingBlock } from "@/components/app/bits";
import { ClientPicker, ClientShell } from "@/components/app/client-shell";
import { RequestForm } from "@/components/app/request-form";
import { Button } from "@/components/ui/button";
import { listClientTicketsFn, reorderTicketsFn } from "@/functions/tickets";
import { chosenClient, clientPage, clientSearch } from "@/lib/page-access";
import { CLIENT_GROUP_LABELS, shifted, type ClientGroup } from "@/lib/tickets";
import type { ClientTicket } from "@/lib/ticket-view";

export const Route = createFileRoute("/requests")({
  validateSearch: clientSearch,
  beforeLoad: clientPage,
  component: RequestsPage,
});

const day = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

function RequestsPage() {
  const { me } = Route.useRouteContext();
  const navigate = Route.useNavigate();
  const clientId = chosenClient(me, Route.useSearch().client);
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const key = ["my-requests", clientId];
  const query = useQuery({
    queryKey: key,
    queryFn: () => listClientTicketsFn({ data: { clientId } }),
    refetchInterval: 60_000,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: key });
  const tickets = query.data ?? [];
  const group = (g: ClientGroup) => tickets.filter((t) => t.group === g);
  const movable = group("next").filter((t) => t.canReorder);

  async function shift(id: string, by: -1 | 1) {
    const order = movable.map((t) => t.id);
    setBusy(true);
    try {
      const res = await reorderTicketsFn({
        data: { clientId, order: shifted(order, order.indexOf(id), by) },
      });
      if (res.error) toast.error(res.error);
      await refresh();
    } catch {
      toast.error("Couldn't change the order. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ClientShell me={me}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Requests</h1>
          <p className="mt-2 max-w-xl text-muted-foreground">
            Ask us for any change here. Requests aren&apos;t instant: we work through them in order,
            and most take one to two business days once we start.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ClientPicker
            me={me}
            clientId={clientId}
            onChange={(client) => navigate({ search: { client } })}
          />
          <Button size="lg" onClick={() => setAdding(true)}>
            <Plus /> New request
          </Button>
        </div>
      </div>

      {query.isLoading ? (
        <LoadingBlock />
      ) : query.error ? (
        <div className="mt-8">
          <ErrorBlock error={query.error} onRetry={() => query.refetch()} />
        </div>
      ) : (
        <div className="mt-8 space-y-8">
          {group("waiting").length > 0 && (
            <Group title={CLIENT_GROUP_LABELS.waiting} hint="Open it to see what we need.">
              {group("waiting").map((t) => (
                <Row key={t.id} ticket={t} highlight />
              ))}
            </Group>
          )}
          <Group title={CLIENT_GROUP_LABELS.working} empty="Nothing right now.">
            {group("working").map((t) => (
              <Row key={t.id} ticket={t} />
            ))}
          </Group>
          <Group
            title={CLIENT_GROUP_LABELS.next}
            hint={
              movable.length > 1
                ? "The top one starts first. Use the arrows to put the most important at the top."
                : undefined
            }
            empty="Nothing waiting."
          >
            {group("next").map((t) => {
              const at = movable.findIndex((m) => m.id === t.id);
              return (
                <Row key={t.id} ticket={t}>
                  {at >= 0 && movable.length > 1 && (
                    <span className="flex">
                      <Button
                        size="icon"
                        variant="ghost"
                        disabled={busy || at === 0}
                        onClick={() => shift(t.id, -1)}
                        aria-label={`Move “${t.title}” up`}
                      >
                        <ArrowUp />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        disabled={busy || at === movable.length - 1}
                        onClick={() => shift(t.id, 1)}
                        aria-label={`Move “${t.title}” down`}
                      >
                        <ArrowDown />
                      </Button>
                    </span>
                  )}
                </Row>
              );
            })}
          </Group>
          {group("done").length > 0 && (
            <Group title={CLIENT_GROUP_LABELS.done}>
              {group("done").map((t) => (
                <Row key={t.id} ticket={t} />
              ))}
            </Group>
          )}
        </div>
      )}
      {adding && (
        <RequestForm
          clientId={clientId}
          onClose={() => setAdding(false)}
          onSent={async () => {
            toast.success("Sent. You can follow it here.");
            await refresh();
          }}
        />
      )}
    </ClientShell>
  );
}

function Group({
  title,
  hint,
  empty,
  children,
}: {
  title: string;
  hint?: string;
  empty?: string;
  children: ReactNode[];
}) {
  return (
    <section aria-label={title}>
      <h2 className="text-sm font-semibold">
        {title}{" "}
        {children.length > 0 && <span className="text-muted-foreground">{children.length}</span>}
      </h2>
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      {children.length === 0 ? (
        <p className="mt-2 rounded-xl border border-dashed px-4 py-3 text-sm text-muted-foreground">
          {empty}
        </p>
      ) : (
        <ul className="mt-2 divide-y overflow-hidden rounded-xl border bg-card shadow-card">
          {children}
        </ul>
      )}
    </section>
  );
}

function Row({
  ticket: t,
  highlight,
  children,
}: {
  ticket: ClientTicket;
  highlight?: boolean;
  children?: ReactNode;
}) {
  const facts = [`#${t.number}`, t.estimate, t.wantedBy && `For ${day(t.wantedBy)}`].filter(
    Boolean,
  );
  return (
    <li className={highlight ? "flex items-center bg-warning-soft" : "flex items-center"}>
      <Link
        to="/requests/$ticketId"
        params={{ ticketId: t.id }}
        className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 hover:bg-muted/50"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium break-words">
            {t.title} {t.cancelled && <Chip>Cancelled</Chip>}
            {t.duringOnboarding && t.group !== "done" && <Chip>During onboarding</Chip>}
          </span>
          <span className="text-xs text-muted-foreground">{facts.join(" · ")}</span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
      </Link>
      {children}
    </li>
  );
}
