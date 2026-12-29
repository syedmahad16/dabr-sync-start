import { Copy, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DONT_KNOW, SOMEONE_ELSE, type AccessGuide } from "@/lib/access-guides";
import { fillSteps, inviteEmail } from "@/lib/requirement-content";
import { cn } from "@/lib/utils";

/** Pick a provider, get its exact steps. Nobody ends up without a next step. */
export function AccessGuidePicker({
  guides,
  value,
  onChange,
  onAskDabr,
  what,
}: {
  guides: Array<Pick<AccessGuide, "id" | "provider" | "link" | "instructions">>;
  value: string;
  onChange: (provider: string) => void;
  /** Opens "I can't do this yet" with this text filled in. */
  onAskDabr: (text: string) => void;
  what: string;
}) {
  const guide = guides.find((g) => g.provider === value);
  const message = `Hi, please give our agency DABR access to ${what}. Invite ${inviteEmail()} as a user with permission to manage it. Please don't send any passwords. Thank you!`;
  return (
    <div className="space-y-4">
      <div>
        <p className="mb-2 text-sm font-medium">Who is it with?</p>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Who is it with?">
          {[...guides.map((g) => g.provider), SOMEONE_ELSE, DONT_KNOW].map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={value === p}
              onClick={() => onChange(p)}
              className={cn(
                "rounded-lg border px-3.5 py-2 text-sm transition-colors",
                value === p
                  ? "border-primary bg-brand-soft font-medium text-primary"
                  : "bg-card hover:bg-muted",
              )}
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      {guide && (
        <div className="space-y-3">
          {guide.link && (
            <Button asChild variant="outline">
              <a href={guide.link} target="_blank" rel="noopener noreferrer">
                Open {guide.provider} <ExternalLink />
              </a>
            </Button>
          )}
          <ol className="list-decimal space-y-2 pl-5 text-sm">
            {fillSteps(guide.instructions, {}).map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        </div>
      )}

      {value === SOMEONE_ELSE && (
        <div className="space-y-2 text-sm">
          <p>Send them this message. When they&apos;ve done it, press the button below.</p>
          <p className="rounded-lg border bg-muted/40 p-3">{message}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                navigator.clipboard.writeText(message).then(
                  () => toast.success("Message copied"),
                  () => toast.error("Couldn't copy. Select the text instead."),
                )
              }
            >
              <Copy /> Copy message
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() =>
                onAskDabr("Someone else manages this. Their name and email or phone number: ")
              }
            >
              I&apos;d rather DABR contacts them
            </Button>
          </div>
        </div>
      )}

      {value === DONT_KNOW && (
        <div className="space-y-2 text-sm">
          <p>
            That&apos;s fine. Try searching your email for a yearly renewal or receipt: the company
            that sent it is usually the one. Or let us find out.
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onAskDabr("I don't know who this is with. Please help me find out.")}
          >
            Ask DABR to find out
          </Button>
        </div>
      )}
    </div>
  );
}
