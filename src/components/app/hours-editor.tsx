import { Copy, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { WEEKDAY_LABELS, WEEKDAYS, type Hours, type Period } from "@/lib/business-details";

export const emptyHours = (): Hours => ({
  weekly: { mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] },
  closures: [],
});

const allDay = (p: Period[]) => p.length === 1 && p[0].open === "00:00" && p[0].close === "24:00";

/** Weekly hours (split days and late nights included) and dated closures. */
export function HoursEditor({
  value,
  onChange,
  hideClosures = false,
}: {
  value: Hours;
  onChange: (h: Hours) => void;
  hideClosures?: boolean;
}) {
  const setDay = (day: (typeof WEEKDAYS)[number], periods: Period[]) =>
    onChange({ ...value, weekly: { ...value.weekly, [day]: periods } });
  const setClosure = (i: number, patch: Partial<Hours["closures"][number]>) =>
    onChange({
      ...value,
      closures: value.closures.map((c, j) => (j === i ? { ...c, ...patch } : c)),
    });

  return (
    <div className="space-y-5">
      <div className="divide-y rounded-lg border">
        {WEEKDAYS.map((day) => {
          const periods = value.weekly[day];
          const label = WEEKDAY_LABELS[day];
          return (
            <div key={day} className="flex flex-wrap items-start gap-x-3 gap-y-2 px-3 py-2.5">
              <span className="w-10 pt-1.5 text-sm font-medium">{label}</span>
              <div className="min-w-[17.5rem] flex-1 space-y-2">
                {periods.length === 0 && (
                  <p className="pt-1.5 text-sm text-muted-foreground">Closed</p>
                )}
                {allDay(periods) ? (
                  <p className="pt-1.5 text-sm">Open 24 hours</p>
                ) : (
                  periods.map((p, i) => (
                    <div key={i} className="flex items-center gap-1.5">
                      <Input
                        type="time"
                        value={p.open}
                        aria-label={`${label} opens`}
                        className="h-8 w-28"
                        onChange={(e) =>
                          setDay(
                            day,
                            periods.map((x, j) => (j === i ? { ...x, open: e.target.value } : x)),
                          )
                        }
                      />
                      <span className="text-sm text-muted-foreground">to</span>
                      <Input
                        type="time"
                        value={p.close === "24:00" ? "00:00" : p.close}
                        aria-label={`${label} closes`}
                        className="h-8 w-28"
                        onChange={(e) =>
                          setDay(
                            day,
                            periods.map((x, j) => (j === i ? { ...x, close: e.target.value } : x)),
                          )
                        }
                      />
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        aria-label={`Remove these ${label} hours`}
                        onClick={() =>
                          setDay(
                            day,
                            periods.filter((_, j) => j !== i),
                          )
                        }
                      >
                        <X />
                      </Button>
                    </div>
                  ))
                )}
              </div>
              <div className="flex flex-wrap gap-1">
                {allDay(periods) ? (
                  <Button type="button" size="sm" variant="ghost" onClick={() => setDay(day, [])}>
                    <X /> Clear
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setDay(
                        day,
                        periods.length
                          ? [...periods, { open: "14:00", close: "18:00" }]
                          : [{ open: "09:00", close: "17:00" }],
                      )
                    }
                  >
                    <Plus /> {periods.length ? "Split day" : "Add hours"}
                  </Button>
                )}
                {periods.length === 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setDay(day, [{ open: "00:00", close: "24:00" }])}
                  >
                    24 hours
                  </Button>
                )}
                {day === "mon" && periods.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      onChange({
                        ...value,
                        weekly: {
                          ...value.weekly,
                          tue: periods,
                          wed: periods,
                          thu: periods,
                          fri: periods,
                        },
                      })
                    }
                  >
                    <Copy /> Copy to Tue–Fri
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        If closing time is earlier than opening time, it means the next morning.
      </p>

      {!hideClosures && (
        <div>
          <h4 className="text-sm font-medium">Dates you&apos;re closed</h4>
          <div className="mt-2 space-y-2">
            {value.closures.map((c, i) => (
              <div key={i} className="flex flex-wrap items-center gap-1.5">
                <Input
                  type="date"
                  value={c.date}
                  aria-label="Closed on"
                  className="h-8 w-40"
                  onChange={(e) => setClosure(i, { date: e.target.value })}
                />
                <Input
                  value={c.note}
                  placeholder="e.g. Christmas"
                  aria-label="Reason"
                  className="h-8 min-w-32 flex-1"
                  onChange={(e) => setClosure(i, { note: e.target.value })}
                />
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8"
                  aria-label="Remove this date"
                  onClick={() =>
                    onChange({ ...value, closures: value.closures.filter((_, j) => j !== i) })
                  }
                >
                  <X />
                </Button>
              </div>
            ))}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                onChange({ ...value, closures: [...value.closures, { date: "", note: "" }] })
              }
            >
              <Plus /> Add a date
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
