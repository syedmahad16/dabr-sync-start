import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageHeader } from "@/components/app/app-shell";
import { Chip, ErrorBlock, LoadingBlock, Panel } from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { listAiOptionsFn, saveAiOptionFn } from "@/functions/ai-options";
import type { AiOption, AiOptionInput } from "@/lib/ai-options";
import { staffPage } from "@/lib/page-access";

export const Route = createFileRoute("/voices")({ beforeLoad: staffPage, component: VoicesPage });

function VoicesPage() {
  const query = useQuery({ queryKey: ["ai-options"], queryFn: () => listAiOptionsFn() });
  return (
    <AppShell>
      <PageHeader
        eyebrow="Setup"
        title="Voices and languages"
        description="What clients can choose from during onboarding. “You pick for me” is always offered."
      />
      {query.isLoading && <LoadingBlock />}
      {query.error && <ErrorBlock error={query.error} onRetry={() => query.refetch()} />}
      {query.data && (
        <div className="grid gap-5 lg:grid-cols-2">
          <OptionList kind="voice" title="Voices" options={query.data} />
          <OptionList kind="language" title="Languages" options={query.data} />
        </div>
      )}
    </AppShell>
  );
}

function OptionList({
  kind,
  title,
  options,
}: {
  kind: AiOption["kind"];
  title: string;
  options: AiOption[];
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [detail, setDetail] = useState("");
  const [sample, setSample] = useState("");
  const [busy, setBusy] = useState(false);
  const rows = options.filter((o) => o.kind === kind);

  async function save(id: string | null, option: AiOptionInput): Promise<boolean> {
    setBusy(true);
    try {
      const res = await saveAiOptionFn({ data: { id, option } });
      if (res.error) toast.error(res.error);
      else await queryClient.invalidateQueries({ queryKey: ["ai-options"] });
      return !res.error;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    if (await save(null, { kind, name, detail, sample_url: sample, active: true })) {
      setName("");
      setDetail("");
      setSample("");
    }
  }

  return (
    <Panel title={title}>
      {rows.length === 0 && (
        <p className="text-sm text-muted-foreground">
          None yet. Until you add some, clients can only choose &ldquo;You pick for me&rdquo;.
        </p>
      )}
      <ul className="divide-y">
        {rows.map(({ id, ...o }) => (
          <li key={id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm first:pt-0">
            <span className="min-w-0 flex-1">
              <span className="font-medium">{o.name}</span> {!o.active && <Chip>Off</Chip>}
              {o.detail && <span className="block text-xs text-muted-foreground">{o.detail}</span>}
            </span>
            {o.sample_url && (
              <audio controls preload="none" src={o.sample_url} className="h-8 w-48" />
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => save(id, { ...o, active: !o.active })}
              aria-label={`Turn ${o.name} ${o.active ? "off" : "on"}`}
            >
              Turn {o.active ? "off" : "on"}
            </Button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="mt-4 grid gap-2 border-t pt-4">
        <Input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={kind === "voice" ? "Name, e.g. Emma" : "Language"}
          aria-label={`New ${kind} name`}
        />
        {kind === "voice" && (
          <>
            <Input
              value={detail}
              onChange={(e) => setDetail(e.target.value)}
              placeholder="Short description, e.g. Female, warm"
              aria-label="Description"
            />
            <Input
              value={sample}
              onChange={(e) => setSample(e.target.value)}
              placeholder="Link to a sample recording (https://…mp3)"
              aria-label="Sample link"
            />
          </>
        )}
        <Button type="submit" disabled={busy} className="justify-self-start">
          {busy ? <Loader2 className="animate-spin" /> : <Plus />} Add {kind}
        </Button>
      </form>
    </Panel>
  );
}
