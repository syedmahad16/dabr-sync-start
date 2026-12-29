import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Check, Layers, Loader2, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageHeader } from "@/components/app/app-shell";
import { FormError } from "@/components/app/auth-card";
import { Chip, EmptyState, ErrorBlock, LoadingBlock, Panel } from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { listTiersFn, saveTierFn } from "@/functions/tiers";
import { MODULE_LABELS, SELLABLE_MODULES } from "@/lib/domain";
import { RULEBOOK_SWITCHES } from "@/lib/fact-catalog";
import { staffPage } from "@/lib/page-access";
import type { Tier } from "@/lib/tiers";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/tiers")({ beforeLoad: staffPage, component: TiersPage });

function TiersPage() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["tiers"], queryFn: () => listTiersFn() });
  const [editing, setEditing] = useState<Tier | "new" | null>(null);

  return (
    <AppShell>
      <PageHeader
        eyebrow="Setup"
        title="Tiers"
        description="What each tier includes. Changing one only affects onboardings you create afterwards."
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus /> New tier
          </Button>
        }
      />
      {query.isLoading && <LoadingBlock label="Loading tiers…" />}
      {query.error && <ErrorBlock error={query.error} onRetry={() => query.refetch()} />}
      {query.data?.length === 0 && (
        <EmptyState icon={<Layers />} title="No tiers yet" description="Add your first one." />
      )}
      <div className="grid gap-5 md:grid-cols-2">
        {query.data?.map((t) => (
          <Panel
            key={t.id}
            title={
              <>
                {t.name} {t.active ? <Chip tone="success">On</Chip> : <Chip>Off</Chip>}
              </>
            }
            description={t.summary}
            actions={
              <Button
                size="sm"
                variant="outline"
                onClick={() => setEditing(t)}
                aria-label={`Edit ${t.name}`}
              >
                <Pencil /> Edit
              </Button>
            }
          >
            <div className="flex flex-wrap gap-1">
              {t.modules.map((m) => (
                <Chip key={m} tone="brand">
                  {MODULE_LABELS[m] ?? m}
                </Chip>
              ))}
            </div>
            <List title="Included" items={t.deliverables} />
            <List title="Not included" items={t.not_included} />
          </Panel>
        ))}
      </div>
      {editing && (
        <TierDialog
          tier={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => queryClient.invalidateQueries({ queryKey: ["tiers"] })}
        />
      )}
    </AppShell>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="mt-3 text-sm">
      <div className="text-xs font-semibold text-muted-foreground">{title}</div>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        {items.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </div>
  );
}

const toLines = (text: string) =>
  text
    .split("\n")
    .map((l) => l.replace(/^\s*[-•*]\s+/, "").trim())
    .filter(Boolean);

function TierDialog({
  tier,
  onClose,
  onSaved,
}: {
  tier: Tier | null;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const [name, setName] = useState(tier?.name ?? "");
  const [summary, setSummary] = useState(tier?.summary ?? "");
  const [modules, setModules] = useState<string[]>(tier?.modules ?? []);
  const [switches, setSwitches] = useState<Record<string, string>>(tier?.switches ?? {});
  const [deliverables, setDeliverables] = useState((tier?.deliverables ?? []).join("\n"));
  const [notIncluded, setNotIncluded] = useState((tier?.not_included ?? []).join("\n"));
  const [active, setActive] = useState(tier?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await saveTierFn({
        data: {
          id: tier?.id ?? null,
          tier: {
            name,
            summary,
            modules,
            switches,
            deliverables: toLines(deliverables),
            not_included: toLines(notIncluded),
            active,
          },
        },
      });
      if (res.error) return setError(res.error);
      await onSaved();
      toast.success("Tier saved");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>{tier ? `Edit ${tier.name}` : "New tier"}</DialogTitle>
            <DialogDescription>
              You can still switch items on or off for each client before creating their onboarding.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="tier-name">Name</Label>
            <Input id="tier-name" required value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tier-summary">Note for staff</Label>
            <Input
              id="tier-summary"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Who it's for. Clients don't see this."
            />
          </div>
          <div>
            <div className="mb-2 text-sm font-medium">What&apos;s sold</div>
            <div className="flex flex-wrap gap-2">
              {SELLABLE_MODULES.map((m) => {
                const on = modules.includes(m);
                return (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setModules(on ? modules.filter((x) => x !== m) : [...modules, m])
                    }
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium",
                      on ? "border-primary bg-brand-soft text-primary" : "text-muted-foreground",
                    )}
                  >
                    {on ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                    {MODULE_LABELS[m]}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <div className="text-sm font-medium">Rulebook switches</div>
            <p className="mb-1 text-xs text-muted-foreground">
              Leave out anything that depends on the client.
            </p>
            <div className="divide-y rounded-lg border">
              {RULEBOOK_SWITCHES.map((s) => (
                <div key={s.key} className="flex items-center justify-between gap-3 px-3 py-2">
                  <label htmlFor={`sw-${s.key}`} className="text-sm">
                    {s.label}
                  </label>
                  {s.kind === "yes_no" ? (
                    <select
                      id={`sw-${s.key}`}
                      value={switches[s.key] ?? ""}
                      onChange={(e) => setSwitches({ ...switches, [s.key]: e.target.value })}
                      className="h-8 rounded-md border bg-card px-2 text-sm"
                    >
                      <option value="">Depends</option>
                      <option value="yes">Yes</option>
                      <option value="no">No</option>
                    </select>
                  ) : (
                    <Input
                      id={`sw-${s.key}`}
                      value={switches[s.key] ?? ""}
                      placeholder="Depends"
                      onChange={(e) => setSwitches({ ...switches, [s.key]: e.target.value })}
                      className="h-8 w-44"
                    />
                  )}
                </div>
              ))}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="tier-in">Included, one per line</Label>
              <Textarea
                id="tier-in"
                rows={5}
                value={deliverables}
                onChange={(e) => setDeliverables(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tier-out">Not included, one per line</Label>
              <Textarea
                id="tier-out"
                rows={5}
                value={notIncluded}
                onChange={(e) => setNotIncluded(e.target.value)}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Clients see both lists when they approve the scope. Don&apos;t add prices.
          </p>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={active} onCheckedChange={(v) => setActive(v === true)} />
            Offer this tier on New onboarding
          </label>
          {error && <FormError>{error}</FormError>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />} Save tier
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
