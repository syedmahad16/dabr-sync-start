import type { ReactNode } from "react";
import { AlertCircle, Check, Loader2, Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  FEATURE_LABELS,
  GATE_ORDER,
  GATE_SHORT,
  STATUS_LABELS,
  type FeatureProgress,
  type ProjectProgress,
  type RequirementStatus,
} from "@/lib/domain";

export function Panel({
  className,
  children,
  title,
  description,
  actions,
  bodyClassName,
}: {
  className?: string;
  children: ReactNode;
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  bodyClassName?: string;
}) {
  return (
    <section className={cn("rounded-xl border bg-card shadow-card", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-3 border-b px-5 py-4">
          <div className="min-w-0">
            {title && <h2 className="text-sm font-semibold">{title}</h2>}
            {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={cn("p-5", bodyClassName)}>{children}</div>
    </section>
  );
}

const STATUS_STYLES: Record<RequirementStatus, string> = {
  not_started: "bg-muted text-muted-foreground ring-border",
  requested: "bg-info-soft text-info ring-info/20",
  submitted: "bg-warning-soft text-warning ring-warning/25",
  verified: "bg-success-soft text-success ring-success/25",
  rejected: "bg-danger-soft text-danger ring-danger/20",
  waived: "bg-muted text-muted-foreground ring-border",
};

export function StatusBadge({
  status,
  owner,
  className,
}: {
  status: string;
  owner?: string;
  className?: string;
}) {
  const s = (status in STATUS_LABELS ? status : "not_started") as RequirementStatus;
  const label =
    owner === "internal" && (s === "requested" || s === "not_started")
      ? "Team to do"
      : STATUS_LABELS[s];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset whitespace-nowrap",
        STATUS_STYLES[s],
        className,
      )}
    >
      {label}
    </span>
  );
}

export function Chip({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: "neutral" | "brand" | "success" | "warning" | "danger" | "info";
  className?: string;
}) {
  const tones = {
    neutral: "bg-muted text-muted-foreground",
    brand: "bg-brand-soft text-primary",
    success: "bg-success-soft text-success",
    warning: "bg-warning-soft text-warning",
    danger: "bg-danger-soft text-danger",
    info: "bg-info-soft text-info",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Horizontal 5-step gate tracker. */
export function GateStepper({
  gateStatus,
  compact = false,
}: {
  gateStatus: ProjectProgress["gateStatus"];
  compact?: boolean;
}) {
  return (
    <ol className="flex items-center gap-1.5">
      {GATE_ORDER.map((g, i) => {
        const st = gateStatus[g];
        return (
          <li key={g} className="flex min-w-0 flex-1 items-center gap-1.5">
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <div
                className={cn(
                  "h-1.5 rounded-full",
                  st === "passed" ? "bg-success" : st === "open" ? "bg-primary" : "bg-muted",
                )}
              />
              {!compact && (
                <span
                  className={cn(
                    "flex items-center gap-1 truncate text-[11px] font-medium",
                    st === "locked" ? "text-muted-foreground" : "text-foreground",
                  )}
                >
                  {st === "passed" ? (
                    <Check className="h-3 w-3 text-success" />
                  ) : st === "locked" ? (
                    <Lock className="h-3 w-3 opacity-60" />
                  ) : (
                    <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                  )}
                  {GATE_SHORT[g]}
                </span>
              )}
            </div>
            {i < GATE_ORDER.length - 1 && <span className="sr-only">then</span>}
          </li>
        );
      })}
    </ol>
  );
}

export function FeatureChips({ features }: { features: FeatureProgress[] }) {
  if (features.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {features.map((f) => (
        <span
          key={f.feature}
          title={`${f.cleared}/${f.total} cleared`}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium",
            f.ready ? "border-success/30 bg-success-soft text-success" : "bg-card",
          )}
        >
          {f.ready ? (
            <Check className="h-3 w-3" />
          ) : (
            <span className="h-1.5 w-1.5 rounded-full bg-primary" />
          )}
          {FEATURE_LABELS[f.feature] ?? f.feature}
          <span className="text-muted-foreground">
            {f.ready ? "ready" : GATE_SHORT[GATE_ORDER[f.gateIndex]]}
          </span>
        </span>
      ))}
    </div>
  );
}

export function ProgressRing({
  value,
  size = 56,
  stroke = 6,
}: {
  value: number;
  size?: number;
  stroke?: number;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          className="fill-none stroke-border"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c - (pct / 100) * c}
          className="fill-none stroke-success transition-[stroke-dashoffset] duration-700"
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center text-xs font-semibold">
        {Math.round(pct)}%
      </div>
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = "neutral",
  onClick,
  active,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  icon?: ReactNode;
  tone?: "neutral" | "warning" | "danger" | "success" | "brand";
  /** Makes the card a filter button. */
  onClick?: () => void;
  active?: boolean;
}) {
  const tones = {
    neutral: "bg-muted text-muted-foreground",
    warning: "bg-warning-soft text-warning",
    danger: "bg-danger-soft text-danger",
    success: "bg-success-soft text-success",
    brand: "bg-brand-soft text-primary",
  };
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      {...(onClick ? { type: "button" as const, onClick, "aria-pressed": active } : {})}
      className={cn(
        "rounded-xl border bg-card p-4 text-left shadow-card",
        onClick && "transition-colors hover:border-primary/40",
        active && "border-primary ring-1 ring-primary/30",
      )}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        {icon && (
          <span
            className={cn(
              "flex h-7 w-7 items-center justify-center rounded-md [&_svg]:h-4 [&_svg]:w-4",
              tones[tone],
            )}
          >
            {icon}
          </span>
        )}
      </div>
      <div className="mt-2 text-2xl font-semibold tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </Tag>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed bg-card/50 px-6 py-14 text-center">
      {icon && (
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-brand-soft text-primary [&_svg]:h-5 [&_svg]:w-5">
          {icon}
        </div>
      )}
      <h3 className="text-sm font-semibold">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function LoadingBlock({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-20 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" />
      {label}
    </div>
  );
}

export function ErrorBlock({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const msg = error instanceof Error ? error.message : "Something went wrong.";
  return (
    <div className="flex items-start gap-3 rounded-xl border border-danger/20 bg-danger-soft p-4 text-sm text-danger">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="flex-1">
        <div className="font-medium">Couldn&apos;t load this page</div>
        <div className="mt-0.5 text-xs opacity-90">{msg}</div>
      </div>
      {onRetry && (
        <button type="button" onClick={onRetry} className="text-xs font-medium underline">
          Try again
        </button>
      )}
    </div>
  );
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "";
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return `${d}d ago`;
}
