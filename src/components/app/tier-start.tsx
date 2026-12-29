import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowRight, Plus, X } from "lucide-react";
import { Chip, ErrorBlock, Panel } from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { listTiersFn } from "@/functions/tiers";
import { MODULE_LABELS } from "@/lib/domain";
import type { Tier } from "@/lib/tiers";

/** The first choice on New onboarding: use a tier instead of a document. */
export function TierPicker({
  current,
  replacesWork,
  onPick,
}: {
  current: string | null;
  /** Something is already filled in, so picking a tier asks once more. */
  replacesWork: boolean;
  onPick: (t: Tier) => void;
}) {
  const query = useQuery({ queryKey: ["tiers"], queryFn: () => listTiersFn() });
  const [confirming, setConfirming] = useState<string | null>(null);
  const tiers = (query.data ?? []).filter((t) => t.active);
  return (
    <Panel
      title="Start from a tier"
      description="No document needed. You can switch items on or off in the next step."
      actions={
        <Button size="sm" variant="ghost" asChild>
          <Link to="/tiers">Edit tiers</Link>
        </Button>
      }
    >
      {query.error ? (
        <ErrorBlock error={query.error} onRetry={() => query.refetch()} />
      ) : tiers.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {query.isLoading
            ? "Loading tiers…"
            : "No tier is switched on yet. Check them in Edit tiers."}
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {tiers.map((t) => (
            <li key={t.id} className="flex flex-col rounded-lg border p-4">
              <div className="font-semibold">{t.name}</div>
              <p className="mt-0.5 text-sm text-muted-foreground">{t.summary}</p>
              <div className="my-3 flex flex-wrap gap-1">
                {t.modules.map((m) => (
                  <Chip key={m} tone="brand">
                    {MODULE_LABELS[m] ?? m}
                  </Chip>
                ))}
              </div>
              {confirming === t.id && (
                <p className="mb-2 text-xs text-warning">
                  This replaces the documents, facts and questions you have now.
                </p>
              )}
              <Button
                size="sm"
                className="mt-auto"
                onClick={() =>
                  replacesWork && confirming !== t.id ? setConfirming(t.id) : onPick(t)
                }
              >
                {confirming === t.id
                  ? "Yes, start over with this tier"
                  : current === t.id
                    ? "Start again from this tier"
                    : "Use this tier"}{" "}
                <ArrowRight />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** What this client gets, on the review step. Starts from the tier's list. */
export function TierDeliverables({
  tier,
  value,
  onChange,
}: {
  tier: Tier;
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const [extra, setExtra] = useState("");
  const added = value.filter((d) => !tier.deliverables.includes(d));
  function add() {
    const d = extra.trim();
    if (d && !value.includes(d)) onChange([...value, d]);
    setExtra("");
  }
  return (
    <Panel
      title={`What's included (${tier.name})`}
      description="The client approves this list. Changes here are for this client only."
    >
      <div className="space-y-2 text-sm">
        {tier.deliverables.map((d) => (
          <label key={d} className="flex items-start gap-2">
            <Checkbox
              className="mt-0.5"
              checked={value.includes(d)}
              onCheckedChange={(v) => onChange(v ? [...value, d] : value.filter((x) => x !== d))}
            />
            {d}
          </label>
        ))}
        {added.map((d) => (
          <div key={d} className="flex items-center gap-2">
            <button
              type="button"
              aria-label={`Remove ${d}`}
              onClick={() => onChange(value.filter((x) => x !== d))}
              className="rounded p-0.5 text-muted-foreground hover:bg-muted"
            >
              <X className="h-4 w-4" />
            </button>
            {d} <Chip>Added</Chip>
          </div>
        ))}
        <div className="flex max-w-md gap-2 pt-1">
          <Input
            value={extra}
            onChange={(e) => setExtra(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add();
              }
            }}
            placeholder="Add something for this client"
            aria-label="Add a deliverable"
            className="h-8"
          />
          <Button type="button" size="sm" variant="outline" onClick={add} disabled={!extra.trim()}>
            <Plus /> Add
          </Button>
        </div>
      </div>
      {tier.not_included.length > 0 && (
        <p className="mt-4 text-xs text-muted-foreground">
          <span className="font-semibold">Not included:</span> {tier.not_included.join(", ")}
        </p>
      )}
    </Panel>
  );
}
