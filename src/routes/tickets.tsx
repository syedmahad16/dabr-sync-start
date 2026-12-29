import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Clock, LifeBuoy, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageHeader } from "@/components/app/app-shell";
import { Chip, ErrorBlock, LoadingBlock, timeAgo } from "@/components/app/bits";
import { ReasonDialog } from "@/components/app/reason-dialog";
import { WorkSettingsDialog } from "@/components/app/work-settings";
import { Button } from "@/components/ui/button";
import { verifyRequirementFn } from "@/functions/checks";
import { getTicketBoardFn, type StaffTicket, type StuckStep } from "@/functions/tickets";
import { staffPage } from "@/lib/page-access";
import { SIZE_LABELS, type TicketStatus } from "@/lib/tickets";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/tickets")({
  validateSearch: (s: Record<string, unknown>): { client?: string } =>
    typeof s.client === "string" ? { client: s.client } : {},
  beforeLoad: staffPage,
  component: TicketBoardPage,
});

function TicketBoardPage() {
  const { client } = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helping, setHelping] = useState<StuckStep | null>(null);
  const query = useQuery({
    queryKey: ["tickets"],
    queryFn: () => getTicketBoardFn(),
    refetchInterval: 60_000,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["tickets"] });
  const data = query.data;
  const mine = (t: { clientId: string | null }) => !client || t.clientId === client;
  const tickets = (data?.tickets ?? []).filter(mine);
  const stuck = (data?.stuck ?? []).filter(mine);
  // Closest to overdue first.
  const working = tickets
    .filter((t) => t.status === "in_progress")
    .sort((a, b) => a.clock.leftMs - b.clock.leftMs);
  const by = (s: TicketStatus) => tickets.filter((t) => t.status === s);
  const fresh = by("submitted").sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const overdue = working.filter((t) => t.clock.overdue).length;
  const nothing = tickets.length + stuck.length === 0;

  return (
    <AppShell>
      <PageHeader
        eyebrow="All clients"
        title="Requests"
        description={
          data && !nothing
            ? [
                `${working.length} in progress${overdue ? `, ${overdue} overdue` : ""}`,
                `${fresh.length} new`,
                stuck.length > 0 && `${stuck.length} stuck in onboarding`,
              ]
                .filter(Boolean)
                .join(" · ")
            : "What clients asked for, and what's due next."
        }
        actions={
          data && (
            <>
              <select
                aria-label="Client"
                value={client ?? ""}
                onChange={(e) =>
                  navigate({ search: e.target.value ? { client: e.target.value } : {} })
                }
                className="h-9 rounded-md border bg-card px-2 text-sm"
              >
                <option value="">All clients</option>
                {data.clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <Button variant="outline" onClick={() => setSettingsOpen(true)}>
                <Clock /> Working hours
              </Button>
            </>
          )
        }
      />
      {query.isLoading && <LoadingBlock />}
      {query.error && <ErrorBlock error={query.error} onRetry={() => query.refetch()} />}
      {data && (
        <div className="space-y-7">
          <Section title="In progress" hint="Closest to overdue first" empty="Nothing in progress.">
            {working.map((t) => (
              <Row
                key={t.id}
                ticket={t}
                time={t.clock.overdue ? `${t.clock.left} over` : `${t.clock.left} left`}
                tone={
                  t.clock.overdue
                    ? "text-danger"
                    : t.clock.leftMs < 4 * 3_600_000
                      ? "text-warning"
                      : undefined
                }
              />
            ))}
          </Section>
          <Section
            title="New"
            hint="Oldest first. Accept them to put them in the queue"
            empty="Nothing new."
          >
            {fresh.map((t) => (
              <Row
                key={t.id}
                ticket={t}
                time={t.clock.responded ? "Answered" : `Waiting ${t.clock.firstResponse}`}
              />
            ))}
          </Section>
          {stuck.length > 0 && (
            <Section
              title="Needs help"
              hint="Onboarding steps a client can't do. These don't use a slot"
            >
              {stuck.map((s) => (
                <li key={s.requirementId} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <LifeBuoy className="h-4 w-4 shrink-0 text-danger" />
                  <div className="min-w-0 flex-1 basis-60 text-sm">
                    <Link
                      to="/projects/$projectId"
                      params={{ projectId: s.projectId }}
                      className="font-medium hover:text-primary"
                    >
                      {s.title}
                    </Link>
                    <p className="break-words text-muted-foreground">“{s.note}”</p>
                    <p className="text-xs text-muted-foreground">
                      {s.clientName} · {timeAgo(s.at)}
                    </p>
                  </div>
                  <Button size="sm" onClick={() => setHelping(s)}>
                    Reply and return
                  </Button>
                </li>
              ))}
            </Section>
          )}
          {by("waiting_on_client").length > 0 && (
            <Section title="Waiting on client" hint="The clock is paused and the slot is free">
              {by("waiting_on_client").map((t) => (
                <Row key={t.id} ticket={t} time={`${t.clock.worked} worked`} />
              ))}
            </Section>
          )}
          {by("queued").length > 0 && (
            <Section title="Up next" hint="Each starts by itself when that client has a free slot">
              {by("queued").map((t) => (
                <Row key={t.id} ticket={t} time="Queued" />
              ))}
            </Section>
          )}
          {by("done").length > 0 && (
            <Section title="Done" hint="The latest 50">
              {by("done").map((t) => (
                <Row key={t.id} ticket={t} time={`Took ${t.clock.worked}`} />
              ))}
            </Section>
          )}
        </div>
      )}
      {settingsOpen && data && (
        <WorkSettingsDialog
          settings={data.settings}
          onClose={() => setSettingsOpen(false)}
          onSaved={refresh}
        />
      )}
      {helping && (
        <ReasonDialog
          open
          onOpenChange={(o) => !o && setHelping(null)}
          mode="reply"
          requirementTitle={helping.title}
          onConfirm={async (reason) => {
            try {
              await verifyRequirementFn({
                data: {
                  projectId: helping.projectId,
                  requirementId: helping.requirementId,
                  action: "reject",
                  reason,
                },
              });
              toast.success("Sent. The step is back on their list.");
              await Promise.all([
                refresh(),
                queryClient.invalidateQueries({ queryKey: ["board"] }),
              ]);
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "Couldn't send");
              throw err;
            }
          }}
        />
      )}
    </AppShell>
  );
}

function Section({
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
        {title} <span className="text-muted-foreground">{children.length}</span>
        {hint && children.length > 0 && (
          <span className="ml-2 text-xs font-normal text-muted-foreground">{hint}</span>
        )}
      </h2>
      {children.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="mt-2 divide-y overflow-hidden rounded-xl border bg-card shadow-card">
          {children}
        </ul>
      )}
    </section>
  );
}

function Row({ ticket: t, time, tone }: { ticket: StaffTicket; time: string; tone?: string }) {
  return (
    <li>
      <Link
        to="/tickets/$ticketId"
        params={{ ticketId: t.id }}
        className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm hover:bg-muted/50"
      >
        <span className="min-w-0 flex-1 basis-64">
          <span className="font-medium break-words">{t.title}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            {t.clientName} #{t.number}
            {t.needsReply && (
              <Chip tone="warning">
                <MessageCircle className="h-3 w-3" /> Client replied
              </Chip>
            )}
            {t.kind === "detail_change" && <Chip tone="info">Detail change</Chip>}
            {t.duringOnboarding && <Chip>During onboarding</Chip>}
            {t.wantedBy && <Chip tone="brand">For {t.wantedBy}</Chip>}
          </span>
        </span>
        <span className="w-28 text-xs text-muted-foreground">
          {t.status === "submitted"
            ? "Not sized yet"
            : `${SIZE_LABELS[t.size]} · ${t.estimateDays} ${t.estimateDays === 1 ? "day" : "days"}`}
        </span>
        <span className={cn("w-32 text-right font-medium tabular-nums", tone)}>{time}</span>
      </Link>
    </li>
  );
}
