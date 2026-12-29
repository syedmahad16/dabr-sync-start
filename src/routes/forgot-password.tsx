import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { AuthCard } from "@/components/app/auth-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requestPasswordResetFn } from "@/functions/auth";

export const Route = createFileRoute("/forgot-password")({ component: ForgotPasswordPage });

function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [result, setResult] = useState<"sent" | "ask" | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await requestPasswordResetFn({ data: { email } });
      setResult(res.emailed ? "sent" : "ask");
    } catch {
      setResult("ask");
    } finally {
      setBusy(false);
    }
  }

  if (result)
    return (
      <AuthCard
        title={result === "sent" ? "Check your email" : "Ask DABR for a link"}
        description={
          result === "sent"
            ? `If ${email} has a login, a link to choose a new password is on its way.`
            : "We can't email a link right now. Message your contact at DABR and they'll send you one."
        }
      >
        <Button asChild variant="outline" className="w-full">
          <Link to="/login">Back to sign in</Link>
        </Button>
      </AuthCard>
    );

  return (
    <AuthCard title="Forgot your password?" description="Enter the email you sign in with.">
      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <Button type="submit" className="w-full" disabled={busy}>
          {busy && <Loader2 className="animate-spin" />} Continue
        </Button>
      </form>
    </AuthCard>
  );
}
