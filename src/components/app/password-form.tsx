import { useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { FormError } from "@/components/app/auth-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Asks for a new password. onSubmit returns an error to show, or null. */
export function PasswordForm({
  email,
  submitLabel,
  onSubmit,
}: {
  email?: string;
  submitLabel: string;
  onSubmit: (password: string) => Promise<string | null>;
}) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setError(await onSubmit(password));
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {/* Lets password managers save the right login. */}
      {email && (
        <input type="hidden" autoComplete="username" name="username" value={email} readOnly />
      )}
      <div className="space-y-1.5">
        <Label htmlFor="new-password">Choose a password</Label>
        <Input
          id="new-password"
          type="password"
          autoComplete="new-password"
          minLength={10}
          maxLength={72}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-describedby="password-help"
        />
        <p id="password-help" className="text-xs text-muted-foreground">
          At least 10 characters. A few random words work well.
        </p>
      </div>
      {error && <FormError>{error}</FormError>}
      <Button type="submit" className="w-full" disabled={busy}>
        {busy && <Loader2 className="animate-spin" />} {submitLabel}
      </Button>
    </form>
  );
}
