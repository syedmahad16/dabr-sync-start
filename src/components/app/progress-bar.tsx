import type { PortalProgress } from "@/lib/portal-progress";

/** Two tones in one bar: confirmed by DABR, and sent but still being checked. */
export function CompletionBar({ progress: p }: { progress: PortalProgress }) {
  return (
    <div>
      <div
        className="relative h-2.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label="Your steps"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={p.sentPct}
        aria-valuetext={`${p.sent + p.confirmed} of ${p.total} sent, ${p.confirmed} confirmed`}
      >
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-primary/40 transition-all"
          style={{ width: `${p.sentPct}%` }}
        />
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-success transition-all"
          style={{ width: `${p.confirmedPct}%` }}
        />
      </div>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <span>
          <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-success" />
          {p.confirmed} confirmed
        </span>
        <span>
          <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-primary/40" />
          {p.sent} sent, being checked
        </span>
        <span>{p.total - p.sent - p.confirmed} left</span>
      </p>
      {p.notes.map((n) => (
        <p key={n} className="mt-1 text-sm">
          {n}
        </p>
      ))}
    </div>
  );
}
