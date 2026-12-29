import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AlertTriangle, ExternalLink, Gauge, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageHeader } from "@/components/app/app-shell";
import { ErrorBlock, LoadingBlock, Panel, timeAgo } from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { checkGroqLimitsFn, getAiUsageFn } from "@/functions/usage";
import { staffPage } from "@/lib/page-access";

export const Route = createFileRoute("/usage")({
  beforeLoad: staffPage,
  component: AiUsagePage,
});

const GROQ_LIMITS_URL = "https://console.groq.com/settings/limits";
const GEMINI_LIMITS_URL = "https://aistudio.google.com/rate-limit?timeRange=last-28-days";

const fmt = (n: number | null | undefined) => (n == null ? "–" : n.toLocaleString());

function Meter({ left, limit }: { left: number; limit: number }) {
  const usedPct = limit > 0 ? Math.min(100, Math.max(0, ((limit - left) / limit) * 100)) : 0;
  const tone =
    left / Math.max(limit, 1) < 0.15
      ? "bg-danger"
      : left / Math.max(limit, 1) < 0.4
        ? "bg-warning"
        : "bg-primary";
  return (
    <div className="h-2 overflow-hidden rounded-full bg-brand-soft">
      <div
        className={cn("h-full rounded-full transition-all", tone)}
        style={{ width: `${usedPct}%` }}
      />
    </div>
  );
}

function ExtLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 font-medium text-primary underline-offset-2 hover:underline"
    >
      {children} <ExternalLink className="h-3 w-3" />
    </a>
  );
}

function AiUsagePage() {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["ai-usage"],
    queryFn: () => getAiUsageFn(),
    refetchInterval: 60000,
  });
  const [checking, setChecking] = useState(false);

  async function checkGroq() {
    setChecking(true);
    try {
      const r = await checkGroqLimitsFn();
      toast.success(`Checked ${r.checked} Groq model${r.checked === 1 ? "" : "s"}`);
      await qc.invalidateQueries({ queryKey: ["ai-usage"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't reach Groq");
    } finally {
      setChecking(false);
    }
  }

  const d = query.data;
  const resetLocal = d
    ? new Date(new Date(d.dayStart).getTime() + 86400000).toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
      })
    : "";
  const lowGroq = d?.groq.filter(
    (g) =>
      g.snapshot?.limitRequests &&
      (g.snapshot.remainingRequests ?? 0) / g.snapshot.limitRequests < 0.15,
  );
  const limitedToday = d ? [...d.groq, ...d.gemini].reduce((n, m) => n + m.rateLimitedToday, 0) : 0;

  return (
    <AppShell>
      <PageHeader
        eyebrow="Settings"
        title={
          <>
            AI <span className="font-accent">usage.</span>
          </>
        }
        description="How much of each AI provider's limit the app has used. Updates every minute."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => query.refetch()}
              disabled={query.isFetching}
            >
              <RefreshCw className={cn(query.isFetching && "animate-spin")} /> Refresh
            </Button>
            <Button size="sm" onClick={checkGroq} disabled={checking || !d?.configured.groq}>
              {checking ? <Loader2 className="animate-spin" /> : <Gauge />} Check Groq limits now
            </Button>
          </>
        }
      />

      {query.isLoading && <LoadingBlock label="Reading the usage log…" />}
      {query.error && <ErrorBlock error={query.error} onRetry={() => query.refetch()} />}

      {d && (
        <div className="space-y-6 animate-fade-up">
          {d.storage === "memory" && (
            <div className="flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning-soft p-3.5 text-sm">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <div>
                <div className="font-medium">Usage history isn&apos;t being saved yet</div>
                <div className="mt-0.5 text-muted-foreground">
                  Run{" "}
                  <code className="rounded bg-card px-1">
                    supabase/migrations/
                    {d.storageProblem === "permission"
                      ? "004_ai_calls_grants.sql"
                      : "003_ai_usage.sql"}
                  </code>{" "}
                  in the Supabase SQL editor
                  {d.storageProblem === "permission"
                    ? " (the table exists, but the server isn't allowed to write to it yet)"
                    : ""}
                  . Until then these numbers only cover calls since the server last started.
                </div>
              </div>
            </div>
          )}
          {(limitedToday > 0 || (lowGroq?.length ?? 0) > 0) && (
            <div className="flex items-start gap-2.5 rounded-xl border border-danger/30 bg-danger-soft p-3.5 text-sm">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
              <div>
                <div className="font-medium text-danger">
                  {limitedToday > 0
                    ? `Hit a rate limit ${limitedToday} time${limitedToday === 1 ? "" : "s"} today`
                    : "A Groq model is nearly out of requests for today"}
                </div>
                <div className="mt-0.5 text-muted-foreground">
                  The app waits and retries, then switches model or provider, so it keeps working
                  but gets slower. If this happens often, consider a paid tier.
                </div>
              </div>
            </div>
          )}

          <Panel
            title="Groq"
            description={
              <>
                Used first for most calls (fast). Groq reports what&apos;s left after every call.
                These numbers are its own. Your limits:{" "}
                <ExtLink href={GROQ_LIMITS_URL}>Groq console</ExtLink>
              </>
            }
          >
            {!d.configured.groq && (
              <p className="text-sm text-muted-foreground">
                GROQ_API_KEY isn&apos;t set on the server.
              </p>
            )}
            <div className="grid gap-4 md:grid-cols-3">
              {d.groq.map((g) => (
                <div key={g.model} className="rounded-xl border p-4">
                  <div className="truncate text-sm font-semibold" title={g.model}>
                    {g.model}
                  </div>
                  {g.snapshot?.limitRequests != null ? (
                    <>
                      <div className="mt-3 flex items-baseline justify-between gap-2">
                        <span className="text-2xl font-semibold">
                          {fmt(g.snapshot.remainingRequests)}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          of {fmt(g.snapshot.limitRequests)} requests left today
                        </span>
                      </div>
                      <div className="mt-2">
                        <Meter
                          left={g.snapshot.remainingRequests ?? 0}
                          limit={g.snapshot.limitRequests}
                        />
                      </div>
                      <dl className="mt-3 space-y-1 text-xs text-muted-foreground">
                        <div className="flex justify-between gap-2">
                          <dt>Tokens per minute</dt>
                          <dd>
                            {fmt(g.snapshot.remainingTokens)} of {fmt(g.snapshot.limitTokens)} left
                          </dd>
                        </div>
                        {g.snapshot.resetRequests && (
                          <div className="flex justify-between gap-2">
                            <dt>Requests refill in</dt>
                            <dd>{g.snapshot.resetRequests}</dd>
                          </div>
                        )}
                        <div className="flex justify-between gap-2">
                          <dt>As of</dt>
                          <dd>{timeAgo(g.snapshot.at)}</dd>
                        </div>
                      </dl>
                    </>
                  ) : (
                    <p className="mt-3 text-xs text-muted-foreground">
                      No limit data yet. Groq reports it after the next call, or click &ldquo;Check
                      Groq limits now&rdquo;.
                    </p>
                  )}
                  <div className="mt-3 border-t pt-3 text-xs text-muted-foreground">
                    Today: {g.callsToday} call{g.callsToday === 1 ? "" : "s"} · {fmt(g.tokensToday)}{" "}
                    tokens
                    {g.rateLimitedToday > 0 && (
                      <span className="text-danger"> · {g.rateLimitedToday} rate-limited</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              &ldquo;Check Groq limits now&rdquo; uses 1 request per model. Groq&apos;s documented
              base limits for these models are about 100 requests a day and 8,000 tokens a minute
              each; your account may differ.
            </p>
          </Panel>

          <Panel
            title="Gemini"
            description={
              <>
                Used for long documents, web research and as the backup. Google doesn&apos;t tell
                apps how much quota is left, so this is the app&apos;s own count. Exact limits and
                usage: <ExtLink href={GEMINI_LIMITS_URL}>AI Studio rate limits</ExtLink>
              </>
            }
            bodyClassName="p-0"
          >
            {!d.configured.gemini && (
              <p className="px-5 py-3 text-sm text-muted-foreground">
                GEMINI_API_KEY isn&apos;t set on the server.
              </p>
            )}
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="px-5 py-2 font-medium">Model</th>
                  <th className="px-3 py-2 text-right font-medium">Calls today</th>
                  <th className="px-3 py-2 text-right font-medium">Tokens today</th>
                  <th className="px-5 py-2 text-right font-medium">Rate-limited</th>
                </tr>
              </thead>
              <tbody>
                {d.gemini.map((g) => (
                  <tr key={g.model} className="border-b last:border-0">
                    <td className="px-5 py-2.5 font-medium">{g.model}</td>
                    <td className="px-3 py-2.5 text-right">{g.callsToday}</td>
                    <td className="px-3 py-2.5 text-right">{fmt(g.tokensToday)}</td>
                    <td
                      className={cn(
                        "px-5 py-2.5 text-right",
                        g.rateLimitedToday > 0 && "font-medium text-danger",
                      )}
                    >
                      {g.rateLimitedToday}
                      {g.lastRateLimitAt && (
                        <span className="ml-1 text-xs font-normal text-muted-foreground">
                          (last {timeAgo(g.lastRateLimitAt)})
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="px-5 py-3 text-xs text-muted-foreground">
              Daily limits reset at midnight Pacific time ({resetLocal} your time).
              &ldquo;Today&rdquo; on this page uses the same day for both providers.
            </p>
          </Panel>

          <div className="grid gap-6 lg:grid-cols-2">
            <Panel
              title="Today by feature"
              description="Which parts of the app are using the AI."
              bodyClassName="p-0"
            >
              {d.features.length === 0 ? (
                <p className="px-5 py-6 text-center text-sm text-muted-foreground">
                  No AI calls yet today.
                </p>
              ) : (
                <table className="w-full text-sm">
                  <tbody>
                    {d.features.map((f) => (
                      <tr key={f.feature} className="border-b last:border-0">
                        <td className="px-5 py-2.5 capitalize">{f.feature}</td>
                        <td className="px-3 py-2.5 text-right">
                          {f.calls} call{f.calls === 1 ? "" : "s"}
                        </td>
                        <td className="px-5 py-2.5 text-right text-muted-foreground">
                          {fmt(f.tokens)} tokens
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="border-t px-5 py-3 text-xs text-muted-foreground">
                Rough cost of one new onboarding: 1 extraction call per ~3,500 characters of
                documents, plus 1 switch scan and 1–2 planner calls (and 1 web search per platform
                if online research is on). Every guide or question-assistant message is 1 more.
              </p>
            </Panel>

            <Panel
              title="Last 7 days"
              description="Calls per day (Pacific time)."
              bodyClassName="p-0"
            >
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="px-5 py-2 font-medium">Day</th>
                    <th className="px-3 py-2 text-right font-medium">Groq</th>
                    <th className="px-3 py-2 text-right font-medium">Gemini</th>
                    <th className="px-5 py-2 text-right font-medium">Rate-limited</th>
                  </tr>
                </thead>
                <tbody>
                  {[...d.days].reverse().map((day) => (
                    <tr key={day.day} className="border-b last:border-0">
                      <td className="px-5 py-2">
                        {new Date(`${day.day}T12:00:00`).toLocaleDateString([], {
                          weekday: "short",
                          month: "short",
                          day: "numeric",
                        })}
                      </td>
                      <td className="px-3 py-2 text-right">{day.groq}</td>
                      <td className="px-3 py-2 text-right">{day.gemini}</td>
                      <td
                        className={cn(
                          "px-5 py-2 text-right",
                          day.rateLimited > 0 && "font-medium text-danger",
                        )}
                      >
                        {day.rateLimited}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          </div>

          {d.recentErrors.length > 0 && (
            <Panel
              title="Recent failed calls"
              description="Last 8 calls that didn't succeed."
              bodyClassName="p-0"
            >
              <table className="w-full text-sm">
                <tbody>
                  {d.recentErrors.map((e, i) => (
                    <tr key={i} className="border-b last:border-0">
                      <td className="px-5 py-2 text-muted-foreground">{timeAgo(e.at)}</td>
                      <td className="px-3 py-2">
                        {e.provider} · {e.model}
                      </td>
                      <td className="px-3 py-2 capitalize text-muted-foreground">{e.feature}</td>
                      <td className="px-5 py-2 text-right">
                        {e.status === 429
                          ? "Rate limit (429)"
                          : e.status === 0
                            ? "Timed out / network"
                            : `Error ${e.status}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          )}
        </div>
      )}
    </AppShell>
  );
}
