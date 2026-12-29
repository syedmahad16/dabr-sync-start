import { useState } from "react";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { signOutFn } from "@/functions/auth";

export function SignOutButton({ className }: { className?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="ghost"
      size="sm"
      className={className}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await signOutFn().catch(() => {});
        // A full load, so nothing from this session stays in memory.
        window.location.assign("/login");
      }}
    >
      <LogOut /> Sign out
    </Button>
  );
}
