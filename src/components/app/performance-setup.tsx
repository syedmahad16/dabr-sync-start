import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/app/auth-card";
import { Chip, ErrorBlock, LoadingBlock, Panel, timeAgo } from "@/components/app/bits";
import { PerformanceView } from "@/components/app/performance-view";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  addCheckFn,
  connectAccountFn,
  disconnectAccountFn,
  getPerformanceFn,
  getPerformanceSetupFn,
  replaceTokenFn,
  setPerformanceVisibleFn,
  type PerformanceSetup as Setup,
} from "@/functions/performance";
import { addDays, METRIC_INFO, METRICS, type Metric } from "@/lib/metrics";

type Refresh = () => Promise<unknown>;
const field = "h-9 w-full rounded-md border bg-card px-2 text-sm";

/** Staff: connect, compare with GoHighLevel, look at the page, then switch it on. */
export function PerformanceSetup({ clientId }: { clientId: string }) {
  const queryClient = useQueryClient();
  const [days, setDays] = useState<7 | 30>(30);
  const [locationId, setLocationId] = useState<string | null>(null);
  const setup = useQuery({
    queryKey: ["performance-setup", clientId],
    queryFn: () => getPerformanceSetupFn({ data: { clientId } }),
  });
  const view = useQuery({
    queryKey: ["performance", clientId, days, locationId],
    queryFn: () => getPerformanceFn({ data: { clientId, days, locationId } }),
    placeholderData: keepPreviousData,
  });
  const refresh: Refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["performance-setup", clientId] }),
      queryClient.invalidateQueries({ queryKey: ["performance", clientId] }),
    ]);

  if (setup.isLoading) return <LoadingBlock />;
  if (setup.error) return <ErrorBlock error={setup.error} onRetry={() => setup.refetch()} />;
  if (!setup.data) return null;
  const s = setup.data;
  return (
    <div className="space-y-5">
      <Visibility clientId={clientId} setup={s} onSaved={refresh} />
      <Connections clientId={clientId} setup={s} onSaved={refresh} />
      {s.connections.length > 0 && <Checks setup={s} onSaved={refresh} />}
      {s.connections.length > 0 && (
        <Panel title="What the client sees">
          {view.data && (
            <PerformanceView
              view={view.data}
              days={days}
              onDays={setDays}
              locationId={locationId}
              onLocation={setLocationId}
            />
          )}
          {view.error && <ErrorBlock error={view.error} onRetry={() => view.refetch()} />}
        </Panel>
      )}
    </div>
  );
}

function Visibility({
  clientId,
  setup: s,
  onSaved,
}: {
  clientId: string;
  setup: Setup;
  onSaved: Refresh;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Panel
      title="Performance page"
      description={
        s.visible
          ? "This client can see it."
          : "Only staff can see it. Compare the numbers for two weeks before you switch it on."
      }
      actions={
        <Button
          size="sm"
          variant={s.visible ? "outline" : "default"}
          disabled={busy || (!s.visible && s.connections.length === 0)}
          onClick={async () => {
            setBusy(true);
            try {
              await setPerformanceVisibleFn({ data: { clientId, visible: !s.visible } });
              await onSaved();
              toast.success(s.visible ? "Hidden from the client" : "The client can see it now");
            } catch {
              toast.error("Couldn't save");
            } finally {
              setBusy(false);
            }
          }}
        >
          {s.visible ? "Hide from client" : "Show to client"}
        </Button>
      }
      bodyClassName="hidden"
    >
      {null}
    </Panel>
  );
}

function Connections({
  clientId,
  setup: s,
  onSaved,
}: {
  clientId: string;
  setup: Setup;
  onSaved: Refresh;
}) {
  const [adding, setAdding] = useState(s.connections.length === 0);
  const [replacing, setReplacing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Panel
      title="GoHighLevel"
      description="Totals up to yesterday, updated every 6 hours. Only counts are stored, no customer details."
      actions={
        !adding && (
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            Connect another
          </Button>
        )
      }
      bodyClassName="space-y-4"
    >
      {s.connections.map((c) => (
        <div key={c.id} className="rounded-xl border p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-medium">{c.label}</span>{" "}
              <span className="text-muted-foreground">{c.account}</span>{" "}
              {c.error || c.stopped ? (
                <Chip tone="danger">
                  <AlertTriangle className="h-3 w-3" /> Not updating
                </Chip>
              ) : c.lastSuccessAt ? (
                <Chip tone="success">Updated {timeAgo(c.lastSuccessAt)}</Chip>
              ) : (
                <Chip>Collecting the last 60 days</Chip>
              )}
            </div>
            <div className="flex gap-1">
              <Button size="sm" variant="ghost" onClick={() => setReplacing(c.id)}>
                New token
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await disconnectAccountFn({ data: { connectionId: c.id } });
                    await onSaved();
                    toast.success("Disconnected. The token is deleted.");
                  } catch {
                    toast.error("Couldn't disconnect");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Disconnect
              </Button>
            </div>
          </div>
          {c.error && <p className="mt-2 text-danger">{c.error}</p>}
          {replacing === c.id && (
            <TokenForm
              onCancel={() => setReplacing(null)}
              onSubmit={async (token) => {
                const res = await replaceTokenFn({ data: { connectionId: c.id, token } });
                if (!res.error) {
                  setReplacing(null);
                  toast.success("New token saved");
                  await onSaved();
                }
                return res.error;
              }}
            />
          )}
        </div>
      ))}
      {adding && (
        <ConnectForm
          clientId={clientId}
          setup={s}
          onDone={async () => {
            setAdding(false);
            toast.success("Connected. The last 60 days arrive over the next half hour.");
            await onSaved();
          }}
          onCancel={s.connections.length ? () => setAdding(false) : undefined}
        />
      )}
    </Panel>
  );
}

function TokenForm({
  onSubmit,
  onCancel,
}: {
  onSubmit: (token: string) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="mt-3 space-y-2"
      onSubmit={async (e: FormEvent) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          setError(await onSubmit(token));
        } catch {
          setError("Couldn't save the token. Please try again.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <Input
        type="password"
        autoComplete="off"
        aria-label="New token"
        placeholder="Paste the new token"
        value={token}
        onChange={(e) => setToken(e.target.value)}
      />
      {error && <FormError>{error}</FormError>}
      <div className="flex gap-2">
        <Button size="sm" type="submit" disabled={busy || !token.trim()}>
          {busy && <Loader2 className="animate-spin" />} Check and save
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function ConnectForm({
  clientId,
  setup: s,
  onDone,
  onCancel,
}: {
  clientId: string;
  setup: Setup;
  onDone: () => Promise<unknown>;
  onCancel?: () => void;
}) {
  const [locationId, setLocationId] = useState("");
  const [account, setAccount] = useState("");
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await connectAccountFn({
        data: { clientId, locationId: locationId || null, account, token },
      });
      if (res.error) setError(res.error);
      else await onDone();
    } catch {
      setError("Couldn't connect. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        <li>In the client&apos;s sub-account, open Settings, then Private Integrations.</li>
        <li>
          Create one with these four read-only permissions: Voice AI dashboard, Forms, Calendars,
          Calendar events.
        </li>
        <li>Paste its token here. It&apos;s stored encrypted and never shown again.</li>
      </ol>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="pf-loc">These numbers are for</Label>
          <select
            id="pf-loc"
            className={field}
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
          >
            <option value="">The whole business</option>
            {s.locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pf-account">Sub-account ID</Label>
          <Input
            id="pf-account"
            required
            value={account}
            onChange={(e) => setAccount(e.target.value)}
          />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="pf-token">Token</Label>
        <Input
          id="pf-token"
          type="password"
          autoComplete="off"
          required
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />
      </div>
      {error && <FormError>{error}</FormError>}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />} Check and connect
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

function Checks({ setup: s, onSaved }: { setup: Setup; onSaved: Refresh }) {
  const [connectionId, setConnectionId] = useState(s.connections[0].id);
  const [metric, setMetric] = useState<Metric>("calls");
  const [from, setFrom] = useState(addDays(s.yesterday, -6));
  const [to, setTo] = useState(s.yesterday);
  const [theirs, setTheirs] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await addCheckFn({
        data: { connectionId, metric, from, to, theirs: Number(theirs), note },
      });
      if (res.error) return setError(res.error);
      setTheirs("");
      setNote("");
      await onSaved();
    } catch {
      setError("Couldn't save. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel
      title="Compare with GoHighLevel"
      description="Read the figure in GoHighLevel for the same days and type it in. We fill in ours."
      bodyClassName="space-y-4"
    >
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {s.connections.length > 1 && (
            <select
              aria-label="Account"
              className={field}
              value={connectionId}
              onChange={(e) => setConnectionId(e.target.value)}
            >
              {s.connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          )}
          <select
            aria-label="Number"
            className={field}
            value={metric}
            onChange={(e) => setMetric(e.target.value as Metric)}
          >
            {METRICS.map((m) => (
              <option key={m} value={m}>
                {METRIC_INFO[m].label}
              </option>
            ))}
          </select>
          <Input
            type="date"
            aria-label="First day"
            required
            max={s.yesterday}
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
          <Input
            type="date"
            aria-label="Last day"
            required
            max={s.yesterday}
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
          <Input
            type="number"
            min={0}
            required
            aria-label="Figure in GoHighLevel"
            placeholder="In GoHighLevel"
            value={theirs}
            onChange={(e) => setTheirs(e.target.value)}
          />
        </div>
        <p className="text-xs text-muted-foreground">Where to look: {METRIC_INFO[metric].source}</p>
        <div className="flex flex-wrap gap-2">
          <Input
            className="min-w-52 flex-1"
            aria-label="Why it differs"
            placeholder="If they differ, why? (optional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <Button type="submit" variant="outline" disabled={busy || theirs === ""}>
            {busy && <Loader2 className="animate-spin" />} Compare
          </Button>
        </div>
        {error && <FormError>{error}</FormError>}
      </form>
      {s.checks.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                {["Number", "Days", "Ours", "GoHighLevel", "Difference", "Note"].map((h) => (
                  <th key={h} className="py-2 pr-4 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.checks.map((c) => {
                const diff = c.ours - c.theirs;
                return (
                  <tr key={c.id} className="border-b align-top last:border-0">
                    <td className="py-2 pr-4">
                      {METRIC_INFO[c.metric].label}
                      <div className="text-xs text-muted-foreground">
                        {c.label} · {c.actor}, {timeAgo(c.at)}
                      </div>
                    </td>
                    <td className="whitespace-nowrap py-2 pr-4">
                      {c.from} to {c.to}
                    </td>
                    <td className="py-2 pr-4 tabular-nums">{c.ours}</td>
                    <td className="py-2 pr-4 tabular-nums">{c.theirs}</td>
                    <td className="py-2 pr-4">
                      {diff === 0 ? (
                        <Chip tone="success">Same</Chip>
                      ) : (
                        <Chip tone="warning">
                          {diff > 0 ? "+" : ""}
                          {diff}
                        </Chip>
                      )}
                    </td>
                    <td className="py-2 text-muted-foreground">{c.note}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
