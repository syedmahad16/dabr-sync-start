import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Copy, KeyRound, Loader2, RefreshCw, Send, UserX } from "lucide-react";
import { toast } from "sonner";
import { Chip, ErrorBlock, LoadingBlock } from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createResetLinkFn,
  inviteMemberFn,
  listClientsFn,
  removeMemberFn,
  type ClientAccess,
  type ClientMember,
} from "@/functions/auth";

interface ShownLink {
  email: string;
  url: string;
  note: string;
}

/** Who can open this client's portal: invite, resend, cancel, remove, reset. */
export function ClientAccessPanel({
  client,
  emailConfigured,
}: {
  client: ClientAccess;
  emailConfigured: boolean;
}) {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [link, setLink] = useState<ShownLink | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  async function run(key: string, action: () => Promise<void>) {
    setBusy(key);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: ["clients"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That didn't work");
    } finally {
      setBusy(null);
    }
  }

  const invite = (address: string) =>
    run(`invite:${address}`, async () => {
      const res = await inviteMemberFn({ data: { clientId: client.id, email: address } });
      setLink({
        email: address,
        url: res.link,
        note: res.emailed
          ? "We emailed this link. You can also send it yourself."
          : emailConfigured
            ? "The email couldn't be sent. Please send this link yourself."
            : "Email isn't set up yet, so please send this link yourself.",
      });
      setEmail("");
    });

  const reset = (m: ClientMember) =>
    run(`reset:${m.id}`, async () => {
      const res = await createResetLinkFn({ data: { memberId: m.id } });
      setLink({
        email: m.email,
        url: res.link,
        note: "Send them this link to choose a new password.",
      });
    });

  const remove = (m: ClientMember) =>
    run(`remove:${m.id}`, async () => {
      await removeMemberFn({ data: { memberId: m.id } });
      setConfirming(null);
      setLink(null);
      toast.success(
        m.status === "invited" ? "Invite cancelled" : `${m.email} no longer has access`,
      );
    });

  return (
    <div className="space-y-4">
      {client.members.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nobody at {client.name} can open the portal yet. Invite them below.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {client.members.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5 text-sm">
              <span className="min-w-0 flex-1 truncate font-medium">{m.email}</span>
              <Chip tone={m.status === "active" ? "success" : m.expired ? "danger" : "warning"}>
                {m.status === "active" ? "Has access" : m.expired ? "Invite expired" : "Invited"}
              </Chip>
              {m.status === "invited" ? (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={Boolean(busy)}
                  onClick={() => invite(m.email)}
                >
                  <RefreshCw /> New link
                </Button>
              ) : (
                <Button size="sm" variant="ghost" disabled={Boolean(busy)} onClick={() => reset(m)}>
                  <KeyRound /> Reset password
                </Button>
              )}
              <Button
                size="sm"
                variant={confirming === m.id ? "destructive" : "ghost"}
                disabled={Boolean(busy)}
                onClick={() => (confirming === m.id ? remove(m) : setConfirming(m.id))}
                onBlur={() => setConfirming(null)}
              >
                <UserX />
                {confirming === m.id
                  ? "Yes, do it"
                  : m.status === "invited"
                    ? "Cancel invite"
                    : "Remove access"}
              </Button>
            </li>
          ))}
        </ul>
      )}

      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void invite(email.trim());
        }}
      >
        <Input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="name@business.com"
          aria-label={`Email to invite to ${client.name}`}
          className="min-w-52 flex-1"
        />
        <Button type="submit" disabled={Boolean(busy)}>
          {busy?.startsWith("invite:") ? <Loader2 className="animate-spin" /> : <Send />} Invite
        </Button>
      </form>

      {link && (
        <div className="space-y-2 rounded-lg border border-primary/20 bg-brand-soft p-3 text-sm">
          <p>
            <span className="font-medium">Link for {link.email}.</span> {link.note} It works once.
          </p>
          <div className="flex gap-2">
            <Input readOnly value={link.url} aria-label="Link" onFocus={(e) => e.target.select()} />
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                navigator.clipboard.writeText(link.url).then(
                  () => toast.success("Link copied"),
                  () => toast.error("Couldn't copy. Select the link instead."),
                )
              }
            >
              <Copy /> Copy
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** The same panel for the client that owns one project. */
export function ProjectClientAccess({ projectId }: { projectId: string }) {
  const query = useQuery({
    queryKey: ["clients", projectId],
    queryFn: () => listClientsFn({ data: { projectId } }),
  });
  if (query.isLoading) return <LoadingBlock />;
  if (query.error) return <ErrorBlock error={query.error} onRetry={() => query.refetch()} />;
  const client = query.data?.clients[0];
  if (!client)
    return (
      <p className="text-sm text-muted-foreground">This project isn&apos;t linked to a client.</p>
    );
  return (
    <ClientAccessPanel client={client} emailConfigured={query.data?.emailConfigured ?? false} />
  );
}
