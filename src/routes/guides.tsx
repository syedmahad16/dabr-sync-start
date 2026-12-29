import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { ExternalLink, Loader2, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageHeader } from "@/components/app/app-shell";
import { FormError } from "@/components/app/auth-card";
import { Chip, ErrorBlock, LoadingBlock, Panel } from "@/components/app/bits";
import { InviteEmailWarning } from "@/components/app/invite-email-warning";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { listGuidesFn, saveGuideFn } from "@/functions/access-guides";
import { GUIDE_STEPS, type AccessGuide } from "@/lib/access-guides";
import { staffPage } from "@/lib/page-access";

export const Route = createFileRoute("/guides")({ beforeLoad: staffPage, component: GuidesPage });

function GuidesPage() {
  const query = useQuery({ queryKey: ["guides"], queryFn: () => listGuidesFn() });
  const [editing, setEditing] = useState<AccessGuide | "new" | null>(null);
  return (
    <AppShell>
      <PageHeader
        eyebrow="Setup"
        title="Access guides"
        description="How clients give DABR access, for each provider. “Someone else manages it” and “I don't know” are always offered."
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus /> New guide
          </Button>
        }
      />
      <InviteEmailWarning className="mb-5" />
      {query.isLoading && <LoadingBlock />}
      {query.error && <ErrorBlock error={query.error} onRetry={() => query.refetch()} />}
      <div className="space-y-5">
        {query.data?.map((g) => (
          <Panel
            key={g.id}
            title={
              <>
                {g.provider} {!g.active && <Chip>Off</Chip>}
              </>
            }
            description={`${GUIDE_STEPS[g.step] ?? g.step} · ${g.checked_on ? `checked ${g.checked_on}` : "never checked"}`}
            actions={
              <>
                {g.source_url && (
                  <Button size="sm" variant="ghost" asChild>
                    <a href={g.source_url} target="_blank" rel="noopener noreferrer">
                      Their help page <ExternalLink />
                    </a>
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setEditing(g)}
                  aria-label={`Edit ${g.provider}`}
                >
                  <Pencil /> Edit
                </Button>
              </>
            }
          >
            <ol className="list-decimal space-y-1 pl-5 text-sm">
              {g.instructions.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          </Panel>
        ))}
      </div>
      {editing && (
        <GuideDialog guide={editing === "new" ? null : editing} onClose={() => setEditing(null)} />
      )}
    </AppShell>
  );
}

function GuideDialog({ guide, onClose }: { guide: AccessGuide | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [step, setStep] = useState(guide?.step ?? "domain.access");
  const [provider, setProvider] = useState(guide?.provider ?? "");
  const [link, setLink] = useState(guide?.link ?? "");
  const [source, setSource] = useState(guide?.source_url ?? "");
  const [text, setText] = useState((guide?.instructions ?? []).join("\n"));
  const [checked, setChecked] = useState(guide?.checked_on ?? "");
  const [active, setActive] = useState(guide?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await saveGuideFn({
        data: {
          id: guide?.id ?? null,
          guide: {
            step,
            provider,
            link,
            source_url: source,
            instructions: text
              .split("\n")
              .map((l) => l.replace(/^\s*(\d+[.)]|[-•*])\s+/, "").trim())
              .filter(Boolean),
            checked_on: checked || null,
            active,
          },
        },
      });
      if (res.error) return setError(res.error);
      await queryClient.invalidateQueries({ queryKey: ["guides"] });
      toast.success("Guide saved");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{guide ? `Edit ${guide.provider}` : "New guide"}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="g-step">Step</Label>
              <select
                id="g-step"
                value={step}
                onChange={(e) => setStep(e.target.value)}
                className="h-9 w-full rounded-md border bg-card px-2 text-sm"
              >
                {Object.entries(GUIDE_STEPS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="g-provider">Provider</Label>
              <Input
                id="g-provider"
                required
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="g-link">Direct link for the client</Label>
            <Input id="g-link" value={link} onChange={(e) => setLink(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="g-text">Steps, one per line</Label>
            <Textarea
              id="g-text"
              rows={7}
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-describedby="g-help"
            />
            <p id="g-help" className="text-xs text-muted-foreground">
              Write {"{invite}"} where DABR&apos;s email should appear.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="g-source">Provider&apos;s help page</Label>
              <Input id="g-source" value={source} onChange={(e) => setSource(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="g-checked">Last checked</Label>
              <Input
                id="g-checked"
                type="date"
                value={checked}
                onChange={(e) => setChecked(e.target.value)}
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={active} onCheckedChange={(v) => setActive(v === true)} />
            Show this guide to clients
          </label>
          {error && <FormError>{error}</FormError>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />} Save guide
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
