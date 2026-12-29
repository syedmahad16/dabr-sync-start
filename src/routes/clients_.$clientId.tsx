import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { AppShell, PageHeader } from "@/components/app/app-shell";
import {
  Chip,
  ErrorBlock,
  FeatureChips,
  LoadingBlock,
  Panel,
  ProgressRing,
} from "@/components/app/bits";
import { BusinessDetails } from "@/components/app/business-details";
import { ClientActivity } from "@/components/app/client-activity";
import { ClientAccessPanel } from "@/components/app/client-access";
import { PerformanceSetup } from "@/components/app/performance-setup";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { setPaymentLinkFn } from "@/functions/access-guides";
import { listClientsFn } from "@/functions/auth";
import { getClientRecordFn } from "@/functions/business-details";
import { pauseRemindersFn } from "@/functions/email";
import { setSlotsFn } from "@/functions/tickets";
import { computeProgress, GATE_LABELS } from "@/lib/domain";
import { staffPage } from "@/lib/page-access";

const TABS = ["overview", "details", "onboarding", "performance", "activity"] as const;
type TabKey = (typeof TABS)[number];

export const Route = createFileRoute("/clients_/$clientId")({
  validateSearch: (s: Record<string, unknown>): { tab?: TabKey } =>
    TABS.includes(s.tab as TabKey) ? { tab: s.tab as TabKey } : {},
  beforeLoad: staffPage,
  component: ClientPage,
});

function ClientPage() {
  const { clientId } = Route.useParams();
  const { tab = "overview" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["client-record", clientId],
    queryFn: () => getClientRecordFn({ data: { clientId } }),
  });
  const access = useQuery({ queryKey: ["clients"], queryFn: () => listClientsFn({ data: {} }) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["client-record", clientId] });
  const record = query.data;
  const serviceNames = useMemo(
    () => new Map((record?.services ?? []).map((s) => [s.id, s.name])),
    [record],
  );
  const people = access.data?.clients.find((c) => c.id === clientId);
  const projects = (record?.projects ?? []).map((p) => ({
    ...p,
    progress: computeProgress(p.requirements),
  }));

  return (
    <AppShell>
      <Link
        to="/clients"
        className="mb-4 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> All clients
      </Link>
      {query.isLoading && <LoadingBlock label="Loading client…" />}
      {query.error && <ErrorBlock error={query.error} onRetry={() => query.refetch()} />}
      {record === null && <ErrorBlock error={new Error("Client not found.")} />}
      {record && (
        <>
          <PageHeader eyebrow="Client" title={record.client.name} />
          <Tabs
            value={tab}
            onValueChange={(v) => navigate({ search: { tab: v as TabKey }, replace: true })}
          >
            <TabsList className="h-auto flex-wrap justify-start">
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="details">Business details</TabsTrigger>
              <TabsTrigger value="onboarding">Onboarding ({projects.length})</TabsTrigger>
              <TabsTrigger value="performance">Performance</TabsTrigger>
              <TabsTrigger value="activity">Activity</TabsTrigger>
            </TabsList>

            <TabsContent value="overview" className="mt-5 space-y-5">
              <div className="grid gap-5 md:grid-cols-2">
                <Panel title="Business details">
                  <p className="text-sm">
                    {record.locations.filter((l) => l.active).length} location
                    {record.locations.filter((l) => l.active).length === 1 ? "" : "s"} ·{" "}
                    {record.services.filter((s) => s.active).length} service
                    {record.services.filter((s) => s.active).length === 1 ? "" : "s"}
                  </p>
                  {record.locations.some((l) => l.active && !l.hours) && (
                    <p className="mt-1 text-sm text-warning">
                      Hours missing for{" "}
                      {record.locations
                        .filter((l) => l.active && !l.hours)
                        .map((l) => l.name)
                        .join(", ")}
                    </p>
                  )}
                  <Button asChild size="sm" variant="outline" className="mt-3">
                    <Link to="/clients/$clientId" params={{ clientId }} search={{ tab: "details" }}>
                      Open <ArrowRight />
                    </Link>
                  </Button>
                </Panel>
                <Panel title="Onboarding">
                  {projects.filter((p) => !p.archived).length === 0 ? (
                    <p className="text-sm text-muted-foreground">Nothing in progress.</p>
                  ) : (
                    projects
                      .filter((p) => !p.archived)
                      .map((p) => (
                        <p key={p.id} className="text-sm">
                          <Link
                            to="/projects/$projectId"
                            params={{ projectId: p.id }}
                            className="font-medium text-primary hover:underline"
                          >
                            {p.name}
                          </Link>{" "}
                          · {p.progress.cleared} of {p.progress.total} cleared
                        </p>
                      ))
                  )}
                </Panel>
              </div>
              <Slots clientId={clientId} current={record.client.activeSlots} onSaved={refresh} />
              <Reminders
                clientId={clientId}
                paused={record.client.remindersPaused}
                onSaved={refresh}
              />
              <PaymentLink
                key={record.client.paymentUrl}
                clientId={clientId}
                current={record.client.paymentUrl}
                onSaved={refresh}
              />
              <Panel title="People" description="Who can open this client's portal.">
                {people ? (
                  <ClientAccessPanel
                    client={people}
                    emailConfigured={access.data?.emailConfigured ?? false}
                  />
                ) : access.error ? (
                  <ErrorBlock error={access.error} onRetry={() => access.refetch()} />
                ) : (
                  <LoadingBlock />
                )}
              </Panel>
            </TabsContent>

            <TabsContent value="details" className="mt-5">
              <BusinessDetails record={record} onSaved={refresh} />
            </TabsContent>

            <TabsContent value="onboarding" className="mt-5">
              <Panel bodyClassName="p-0">
                <ul className="divide-y">
                  {projects.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center gap-4 px-5 py-3.5">
                      <ProgressRing
                        value={p.progress.total ? (p.progress.cleared / p.progress.total) * 100 : 0}
                        size={44}
                        stroke={5}
                      />
                      <div className="min-w-0 flex-1">
                        <Link
                          to="/projects/$projectId"
                          params={{ projectId: p.id }}
                          className="text-sm font-semibold hover:text-primary"
                        >
                          {p.name}
                        </Link>{" "}
                        {p.archived && <Chip>Archived</Chip>}
                        <p className="text-xs text-muted-foreground">
                          {p.progress.allClear
                            ? "Ready for go-live"
                            : `${GATE_LABELS[p.progress.currentGate]} · ${p.progress.cleared} of ${p.progress.total} cleared`}
                        </p>
                      </div>
                      <FeatureChips features={p.progress.features} />
                    </li>
                  ))}
                </ul>
              </Panel>
            </TabsContent>

            <TabsContent value="performance" className="mt-5">
              <PerformanceSetup clientId={clientId} />
            </TabsContent>

            <TabsContent value="activity" className="mt-5">
              <ClientActivity
                items={record.activity}
                serviceNames={serviceNames}
                onChanged={refresh}
              />
            </TabsContent>
          </Tabs>
        </>
      )}
    </AppShell>
  );
}

function Slots({
  clientId,
  current,
  onSaved,
}: {
  clientId: string;
  current: number;
  onSaved: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  async function save(slots: number) {
    setBusy(true);
    try {
      await setSlotsFn({ data: { clientId, slots } });
      await onSaved();
      toast.success("Saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel
      title="Requests"
      description="How many run at once for this client. Quick jobs don't count."
      actions={
        <Button asChild size="sm" variant="outline">
          <Link to="/tickets" search={{ client: clientId }}>
            See their requests <ArrowRight />
          </Link>
        </Button>
      }
    >
      <label className="flex items-center gap-2 text-sm">
        Working on at the same time
        <select
          value={current}
          disabled={busy}
          onChange={(e) => save(Number(e.target.value))}
          className="h-9 rounded-md border bg-card px-2 text-sm"
        >
          {Array.from({ length: Math.max(6, current) }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
    </Panel>
  );
}

function Reminders({
  clientId,
  paused,
  onSaved,
}: {
  clientId: string;
  paused: boolean;
  onSaved: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  async function toggle() {
    setBusy(true);
    try {
      await pauseRemindersFn({ data: { clientId, paused: !paused } });
      await onSaved();
      toast.success(paused ? "Reminders are on" : "Reminders are paused");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel
      title="Onboarding reminders"
      description="One email after 2, 4 and 6 quiet days, while steps are waiting for them."
      actions={
        <Button size="sm" variant="outline" disabled={busy} onClick={toggle}>
          {paused ? "Turn on" : "Pause"}
        </Button>
      }
    >
      <p className="text-sm">
        {paused ? "Paused for this client." : "On, once email is connected."}
      </p>
    </Panel>
  );
}

function PaymentLink({
  clientId,
  current,
  onSaved,
}: {
  clientId: string;
  current: string;
  onSaved: () => Promise<unknown>;
}) {
  const [url, setUrl] = useState(current);
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await setPaymentLinkFn({ data: { clientId, url } });
      if (res.error) toast.error(res.error);
      else {
        toast.success(url.trim() ? "Payment link saved" : "Payment link removed");
        await onSaved();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel
      title="Payment page"
      description="Shown on the client's home page as a link. Card details never go through this app."
    >
      <form onSubmit={save} className="flex flex-wrap gap-2">
        <Input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://… (leave empty for none)"
          aria-label="Payment page link"
          className="min-w-60 flex-1"
        />
        <Button type="submit" variant="outline" disabled={busy || url.trim() === current}>
          Save link
        </Button>
      </form>
    </Panel>
  );
}
