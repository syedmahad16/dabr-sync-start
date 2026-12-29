import { useState } from "react";
import { AlertTriangle, LineChart } from "lucide-react";
import { EmptyState, timeAgo } from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import type { PerformanceView as View } from "@/functions/performance";
import { changeText, METRIC_INFO, type MetricSummary } from "@/lib/metrics";
import { cn } from "@/lib/utils";

const shortDay = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** The same page for the client and for staff checking it first. */
export function PerformanceView({
  view: v,
  days,
  onDays,
  locationId,
  onLocation,
}: {
  view: View;
  days: 7 | 30;
  onDays: (d: 7 | 30) => void;
  locationId: string | null;
  onLocation: (id: string | null) => void;
}) {
  const [table, setTable] = useState(false);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {v.business.logo && (
            <img
              src={v.business.logo}
              alt=""
              className="h-10 max-w-32 object-contain"
              onError={(e) => (e.currentTarget.style.display = "none")}
            />
          )}
          <div>
            <p className="font-semibold">{v.business.name}</p>
            <p className="text-sm text-muted-foreground">
              {shortDay(v.from)} to {shortDay(v.until)}
              {v.lastUpdated && ` · updated ${timeAgo(v.lastUpdated)}`}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {v.locations.length > 1 && (
            <select
              aria-label="Location"
              value={locationId ?? ""}
              onChange={(e) => onLocation(e.target.value || null)}
              className="h-9 rounded-md border bg-card px-2 text-sm"
            >
              <option value="">All locations</option>
              {v.locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          )}
          <div className="flex rounded-full border bg-card p-0.5" role="group" aria-label="Period">
            {([7, 30] as const).map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={days === d}
                onClick={() => onDays(d)}
                className={cn(
                  "rounded-full px-3 py-1.5 text-sm font-medium",
                  days === d ? "bg-brand-soft text-primary" : "text-muted-foreground",
                )}
              >
                {d} days
              </button>
            ))}
          </div>
        </div>
      </div>

      {v.state === "stopped" && (
        <p className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning-soft p-4 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          <span>
            <span className="font-medium">
              These numbers stopped updating {timeAgo(v.lastUpdated)}.
            </span>{" "}
            What you see was right then. DABR can see this too and will get it going again.
          </span>
        </p>
      )}

      {v.state === "none" ? (
        <EmptyState
          icon={<LineChart />}
          title="Your numbers are on their way"
          description="Once your calls, forms and appointments start coming in, you'll see them here day by day. There's nothing you need to do."
        />
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            {v.metrics.map((m) => (
              <MetricCard key={m.metric} metric={m} length={days} table={table} />
            ))}
          </div>
          <Button size="sm" variant="ghost" onClick={() => setTable((t) => !t)}>
            {table ? "Show charts" : "Show as a table"}
          </Button>
        </>
      )}
    </div>
  );
}

function MetricCard({
  metric: m,
  length,
  table,
}: {
  metric: MetricSummary;
  length: number;
  table: boolean;
}) {
  const info = METRIC_INFO[m.metric];
  return (
    <section aria-label={info.label} className="rounded-2xl border bg-card p-5 shadow-card">
      <h2 className="text-sm font-medium">{info.label}</h2>
      {m.total === null ? (
        <p className="mt-2 text-lg text-muted-foreground">No data for this period</p>
      ) : (
        <>
          <p className="mt-1 text-4xl font-semibold tracking-tight">
            {m.total.toLocaleString("en-US")}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">{changeText(m, length)}</p>
          {table ? (
            <DayTable metric={m} label={info.label} />
          ) : (
            <DayBars metric={m} label={info.label} />
          )}
        </>
      )}
      <p className="mt-4 text-xs text-muted-foreground">{info.definition}</p>
    </section>
  );
}

const HEIGHT = 72;

/** One bar per day. A gap means that day isn't known; a flat line on the base means zero. */
function DayBars({ metric: m, label }: { metric: MetricSummary; label: string }) {
  const [at, setAt] = useState<number | null>(null);
  const max = Math.max(1, ...m.days.map((d) => d.value ?? 0));
  const hovered = at === null ? null : m.days[at];
  return (
    <div className="mt-4" onMouseLeave={() => setAt(null)}>
      <p className="h-5 text-xs text-muted-foreground" aria-live="polite">
        {hovered && (
          <>
            {shortDay(hovered.day)}:{" "}
            <span className="font-medium text-foreground">{hovered.value ?? "no data"}</span>
          </>
        )}
      </p>
      <div
        role="img"
        aria-label={`${label} per day, highest ${max}. Use “Show as a table” for every value.`}
        className="flex items-end gap-0.5 border-b"
        style={{ height: HEIGHT }}
      >
        {m.days.map((d, i) => (
          <div
            key={d.day}
            className="flex h-full flex-1 items-end justify-center"
            onMouseEnter={() => setAt(i)}
            onTouchStart={() => setAt(i)}
          >
            {d.value !== null && (
              <div
                className={cn(
                  "w-full max-w-6 rounded-t bg-primary transition-opacity",
                  at !== null && at !== i && "opacity-50",
                )}
                style={{ height: d.value === 0 ? 0 : Math.max(3, (d.value / max) * HEIGHT) }}
              />
            )}
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-muted-foreground">
        <span>{shortDay(m.days[0].day)}</span>
        <span>{shortDay(m.days[m.days.length - 1].day)}</span>
      </div>
    </div>
  );
}

function DayTable({ metric: m, label }: { metric: MetricSummary; label: string }) {
  return (
    <div className="mt-4 max-h-52 overflow-y-auto rounded-lg border">
      <table className="w-full text-sm">
        <caption className="sr-only">{label} per day</caption>
        <tbody>
          {[...m.days].reverse().map((d) => (
            <tr key={d.day} className="border-b last:border-0">
              <th scope="row" className="px-3 py-1.5 text-left font-normal text-muted-foreground">
                {shortDay(d.day)}
              </th>
              <td className="px-3 py-1.5 text-right tabular-nums">{d.value ?? "No data"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
