import { useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/app/auth-card";
import { Button } from "@/components/ui/button";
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
import { saveWorkSettingsFn } from "@/functions/tickets";
import type { WorkSettings } from "@/lib/business-time";

/** When DABR works. Every clock on the board is counted with this. */
export function WorkSettingsDialog({
  settings,
  onClose,
  onSaved,
}: {
  settings: WorkSettings;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const [s, setS] = useState(settings);
  const [holidays, setHolidays] = useState(settings.holidays.join("\n"));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await saveWorkSettingsFn({
        data: { ...s, holidays: holidays.split(/[\s,]+/).filter(Boolean) },
      });
      if (res.error) return setError(res.error);
      await onSaved();
      toast.success("Working hours saved");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={save} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Working hours</DialogTitle>
            <DialogDescription>
              One business day is one full day of these hours. Weekends and holidays don&apos;t
              count. Changing this recounts every clock.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="ws-tz">Time zone</Label>
            <select
              id="ws-tz"
              value={s.timezone}
              onChange={(e) => setS({ ...s, timezone: e.target.value })}
              className="h-9 w-full rounded-md border bg-card px-2 text-sm"
            >
              {Intl.supportedValuesOf("timeZone").map((z) => (
                <option key={z} value={z}>
                  {z.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="ws-start">Day starts</Label>
              <Input
                id="ws-start"
                type="time"
                required
                value={s.dayStart}
                onChange={(e) => setS({ ...s, dayStart: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ws-end">Day ends</Label>
              <Input
                id="ws-end"
                type="time"
                required
                value={s.dayEnd}
                onChange={(e) => setS({ ...s, dayEnd: e.target.value })}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ws-holidays">Holidays</Label>
            <Textarea
              id="ws-holidays"
              rows={4}
              value={holidays}
              onChange={(e) => setHolidays(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              One per line. 12-25 is every year; 2027-11-25 is that day only.
            </p>
          </div>
          {error && <FormError>{error}</FormError>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />} Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
