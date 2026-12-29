import { AlertTriangle } from "lucide-react";
import { hasInviteEmail } from "@/lib/requirement-content";
import { cn } from "@/lib/utils";

/** Without the setting, clients are told to invite an email they can't see. */
export function InviteEmailWarning({ className }: { className?: string }) {
  if (hasInviteEmail()) return null;
  return (
    <p
      className={cn(
        "flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-soft p-3.5 text-sm",
        className,
      )}
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
      <span>
        Clients won&apos;t know which email to invite. Set VITE_AGENCY_INVITE_EMAIL to DABR&apos;s
        address in the app&apos;s settings.
      </span>
    </p>
  );
}
