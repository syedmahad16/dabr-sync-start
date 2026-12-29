import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent, type ReactNode } from "react";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { AppShell, PageHeader } from "@/components/app/app-shell";
import { FormError } from "@/components/app/auth-card";
import { Chip, ErrorBlock, LoadingBlock, Panel, timeAgo } from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  getEmailSettingsFn,
  retryEmailFn,
  saveEmailSettingsFn,
  sendTestEmailFn,
  type EmailSettings,
} from "@/functions/email";
import { staffPage } from "@/lib/page-access";

export const Route = createFileRoute("/email")({
  beforeLoad: staffPage,
  component: EmailPage,
});

const MODES = [
  { value: "off", label: "Nobody", hint: "Alerts and reminders are off. Staff copy invite links." },
  { value: "only_to", label: "Only these addresses", hint: "For trying it out first." },
  { value: "everyone", label: "Everyone", hint: "Staff and clients get their alerts." },
] as const;

function EmailPage() {
  const { me } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["email"], queryFn: () => getEmailSettingsFn() });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["email"] });
  return (
    <AppShell>
      <PageHeader
        title="Email"
        description="Connect an email service once, and the portal sends its own alerts and reminders."
      />
      {query.isLoading && <LoadingBlock />}
      {query.error && <ErrorBlock error={query.error} onRetry={() => query.refetch()} />}
      {query.data && (
        <div className="space-y-5">
          <SettingsForm
            key={JSON.stringify([query.data.mode, query.data.from, query.data.hasKey])}
            current={query.data}
            myEmail={me.email}
            onSaved={refresh}
          />
          <Recent settings={query.data} onChanged={refresh} />
        </div>
      )}
    </AppShell>
  );
}

function SettingsForm({
  current,
  myEmail,
  onSaved,
}: {
  current: EmailSettings;
  myEmail: string;
  onSaved: () => Promise<unknown>;
}) {
  const [apiKey, setApiKey] = useState("");
  const [from, setFrom] = useState(current.from);
  const [replyTo, setReplyTo] = useState(current.replyTo);
  const [appUrl, setAppUrl] = useState(
    () => current.appUrl || (typeof window === "undefined" ? "" : window.location.origin),
  );
  const [mode, setMode] = useState(current.mode);
  const [onlyTo, setOnlyTo] = useState(
    (current.onlyTo.length ? current.onlyTo : [myEmail]).join("\n"),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "test" | null>(null);

  async function run(what: "save" | "test") {
    setBusy(what);
    setError(null);
    try {
      const res = await saveEmailSettingsFn({
        data: {
          apiKey,
          from,
          replyTo,
          appUrl,
          mode,
          onlyTo: onlyTo.split(/[\s,]+/).filter(Boolean),
        },
      });
      if (res.error) return setError(res.error);
      if (what === "test") {
        const test = await sendTestEmailFn();
        if (test.error) return setError(test.error);
        toast.success(`Test sent to ${myEmail}`);
      } else toast.success("Saved");
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Panel>
      <form
        className="space-y-7"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void run("save");
        }}
      >
        <Step n={1} title="Connect Resend" done={current.hasKey}>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            <li>
              Make an account at{" "}
              <a
                href="https://resend.com"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary hover:underline"
              >
                resend.com
              </a>{" "}
              and add DABR&apos;s domain. Resend shows a few DNS records to add.
            </li>
            <li>When the domain says verified, create an API key and paste it here.</li>
          </ol>
          <Field id="em-key" label="API key">
            <Input
              id="em-key"
              type="password"
              autoComplete="off"
              value={apiKey}
              placeholder={current.hasKey ? "Saved. Paste a new one to replace it" : "re_…"}
              onChange={(e) => setApiKey(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Stored encrypted. It&apos;s never shown again.
            </p>
          </Field>
        </Step>

        <Step n={2} title="Sender and links" done={Boolean(current.from && current.appUrl)}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="em-from" label="From">
              <Input
                id="em-from"
                required
                value={from}
                placeholder="DABR <hello@your-domain.com>"
                onChange={(e) => setFrom(e.target.value)}
              />
            </Field>
            <Field id="em-reply" label="Replies go to (optional)">
              <Input
                id="em-reply"
                type="email"
                value={replyTo}
                onChange={(e) => setReplyTo(e.target.value)}
              />
            </Field>
          </div>
          <Field id="em-url" label="The portal's address">
            <Input
              id="em-url"
              required
              value={appUrl}
              onChange={(e) => setAppUrl(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Links in emails open here. Use the published address, not the AI Studio preview.
            </p>
          </Field>
        </Step>

        <Step n={3} title="Who gets email" done={current.mode !== "off"}>
          <div className="space-y-2">
            {MODES.map((m) => (
              <label key={m.value} className="flex items-start gap-2 text-sm">
                <input
                  type="radio"
                  name="mode"
                  className="mt-1 accent-primary"
                  checked={mode === m.value}
                  onChange={() => setMode(m.value)}
                />
                <span>
                  <span className="font-medium">{m.label}</span>
                  <span className="block text-muted-foreground">{m.hint}</span>
                </span>
              </label>
            ))}
          </div>
          {mode === "only_to" && (
            <Textarea
              rows={2}
              value={onlyTo}
              aria-label="Addresses, one per line"
              onChange={(e) => setOnlyTo(e.target.value)}
            />
          )}
        </Step>

        {error && <FormError>{error}</FormError>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy !== null}>
            {busy === "save" && <Loader2 className="animate-spin" />} Save
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy !== null || (!current.hasKey && !apiKey)}
            onClick={() => run("test")}
          >
            {busy === "test" && <Loader2 className="animate-spin" />} Save and email me a test
          </Button>
        </div>
      </form>
    </Panel>
  );
}

function Step({
  n,
  title,
  done,
  children,
}: {
  n: number;
  title: string;
  done: boolean;
  children: ReactNode;
}) {
  return (
    <section className="flex gap-4">
      <span
        className={
          done
            ? "flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-success text-white"
            : "flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-soft text-sm font-semibold text-primary"
        }
      >
        {done ? <Check className="h-4 w-4" aria-label="Done" /> : n}
      </span>
      <div className="min-w-0 flex-1 space-y-3">
        <h2 className="pt-0.5 font-semibold">{title}</h2>
        {children}
      </div>
    </section>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

const STATUS = {
  sent: { label: "Sent", tone: "success" },
  pending: { label: "Waiting", tone: "neutral" },
  failed: { label: "Failed", tone: "danger" },
  held_back: { label: "Held back", tone: "warning" },
} as const;

function Recent({
  settings: s,
  onChanged,
}: {
  settings: EmailSettings;
  onChanged: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  // It runs every 5 minutes, so 20 without a run means something is wrong.
  const stopped =
    s.mode !== "off" && (!s.lastRunAt || Date.now() - Date.parse(s.lastRunAt) > 20 * 60_000);
  return (
    <Panel
      title="Recent emails"
      description={
        s.lastRunAt
          ? `Checked for new emails ${timeAgo(s.lastRunAt)}. This happens every 5 minutes.`
          : "Emails go out within about 10 minutes of something happening."
      }
      bodyClassName="p-0"
    >
      {stopped && (
        <p className="border-b bg-warning-soft px-5 py-3 text-sm">
          {s.lastRunAt
            ? "The regular check has stopped. Make sure the portal's address above opens this app."
            : "Waiting for the first check. If this is still here in 10 minutes, make sure the portal's address above opens this app."}
        </p>
      )}
      {s.recent.length === 0 ? (
        <p className="p-5 text-sm text-muted-foreground">Nothing yet.</p>
      ) : (
        <ul className="divide-y">
          {s.recent.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
              <div className="min-w-0 flex-1 basis-60">
                <p className="break-words">{e.subject ?? "Not written yet"}</p>
                <p className="text-xs text-muted-foreground">
                  {e.to} · {timeAgo(e.at)}
                </p>
                {e.error && e.status !== "sent" && <p className="text-xs text-danger">{e.error}</p>}
              </div>
              <Chip tone={STATUS[e.status].tone}>{STATUS[e.status].label}</Chip>
              {(e.status === "failed" || e.status === "held_back") && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await retryEmailFn({ data: { emailId: e.id } });
                      toast.success("It goes out with the next check");
                      await onChanged();
                    } catch {
                      toast.error("Couldn't retry");
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Send again
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
