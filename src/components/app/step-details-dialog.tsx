import { useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { FormError } from "@/components/app/auth-card";
import { emptyHours, HoursEditor } from "@/components/app/hours-editor";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { saveDetailFn, type SaveDetailInput, type StepDetails } from "@/functions/business-details";
import { describeWeek, WEEKDAY_LABELS, type Hours } from "@/lib/business-details";
import { timezoneToText } from "@/lib/shared-details";

const NEW = "new";
const SKIP = "skip";

interface LocationChoice {
  /** A location's id, NEW, SKIP, or "" while staff still have to choose. */
  target: string;
  newId: string;
  name: string;
  weekly: Hours["weekly"] | null;
  editing: boolean;
}

/**
 * Shows staff what verifying a step will save to the client's shared record,
 * next to what is live now. Nothing is saved until they confirm.
 */
export function StepDetailsDialog({
  title,
  details,
  onClose,
  onSaved,
}: {
  title: string;
  details: StepDetails;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { plan, clientId } = details;
  const [rows, setRows] = useState<LocationChoice[]>(() =>
    plan.locations.map((l) => ({
      target: l.match.status === "match" ? l.match.id : l.match.status === "new" ? NEW : "",
      newId: crypto.randomUUID(),
      name: l.typedName || "Main location",
      weekly: l.weekly,
      editing: false,
    })),
  );
  const [services, setServices] = useState(() =>
    plan.services.map((s) => ({ save: true, id: s.id ?? crypto.randomUUID() })),
  );
  const [everywhere, setEverywhere] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);

  const setRow = (i: number, patch: Partial<LocationChoice>) =>
    setRows((all) => all.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const undecided = rows.some((r) => !r.target);
  const targets = rows.map((r) => r.target).filter((t) => t && t !== NEW && t !== SKIP);
  const sameTwice = new Set(targets).size !== targets.length;
  const needHours = rows.some(
    (r, i) => r.target !== SKIP && plan.locations[i].hoursText && !r.weekly,
  );
  const newServices = plan.services.some((s, i) => !s.id && services[i].save);

  const serviceList = (ids: string[]) =>
    ids.map((id) => details.services.find((s) => s.id === id)?.name ?? "?").join(", ") || "None";

  async function save() {
    setBusy(true);
    setError(null);
    const changes: SaveDetailInput[] = [];
    const locationIds = details.locations.filter((l) => l.active).map((l) => l.id);
    rows.forEach((r, i) => {
      if (r.target === SKIP) return;
      const typed = plan.locations[i];
      const live = details.locations.find((l) => l.id === r.target);
      const id = live?.id ?? r.newId;
      if (!live) {
        locationIds.push(id);
        changes.push({
          clientId,
          kind: "location",
          id,
          value: {
            name: r.name,
            timezone: typed.timezone ?? details.timezone,
            address: typed.address,
            phone: typed.phone,
          },
          expected: null,
        });
      } else if (
        (typed.timezone && typed.timezone !== live.timezone) ||
        typed.address ||
        typed.phone
      ) {
        const { name, address, phone, timezone, active } = live;
        const expected = { name, address, phone, timezone, active };
        changes.push({
          clientId,
          kind: "location",
          id,
          value: {
            ...expected,
            timezone: typed.timezone ?? timezone,
            address: typed.address ?? address,
            phone: typed.phone ?? phone,
          },
          expected,
        });
      }
      if (r.weekly && typed.hoursText)
        changes.push({
          clientId,
          kind: "hours",
          id,
          value: {
            weekly: r.weekly,
            closures: typed.closures ?? live?.hours?.closures ?? [],
          },
          expected: live?.hours ?? null,
        });
      if (typed.serviceIds)
        changes.push({
          clientId,
          kind: "location_services",
          id,
          value: typed.serviceIds,
          expected: live?.serviceIds ?? [],
        });
    });
    if (plan.settings) {
      const now = details.settings;
      changes.push({
        clientId,
        kind: "settings",
        id: clientId,
        value: {
          voice: plan.settings.voice !== undefined ? plan.settings.voice : now?.voice,
          languages: plan.settings.languages ?? now?.languages ?? [],
          logo_url: now?.logo_url,
        },
        expected: now,
      });
    }
    const added: string[] = [];
    plan.services.forEach((s, i) => {
      if (!services[i].save) return;
      const live = details.services.find((x) => x.id === s.id);
      if (live) {
        const { name, description, price_note, anything_else, active } = live;
        const expected = { name, description, price_note, anything_else, active };
        changes.push({
          clientId,
          kind: "service",
          id: live.id,
          value: {
            ...expected,
            price_note: s.priceNote ?? price_note,
            description: s.description ?? description,
            anything_else: s.anythingElse ?? anything_else,
          },
          expected,
        });
      } else {
        added.push(services[i].id);
        changes.push({
          clientId,
          kind: "service",
          id: services[i].id,
          value: {
            name: s.name,
            price_note: s.priceNote,
            description: s.description,
            anything_else: s.anythingElse,
          },
          expected: null,
        });
      }
    });
    if (everywhere && added.length)
      for (const id of locationIds) {
        const now = details.locations.find((l) => l.id === id)?.serviceIds ?? [];
        changes.push({
          clientId,
          kind: "location_services",
          id,
          value: [...now, ...added],
          expected: now,
        });
      }
    try {
      for (const data of changes) {
        const res = await saveDetailFn({ data });
        if (res.error) throw new Error(res.error);
      }
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save. Please try again.");
      setStale(true); // part of it may be saved: start again from what's live
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Save to business details</DialogTitle>
          <DialogDescription>
            <span className="font-medium text-foreground">{title}</span>
            <br />
            Check what goes on the client&apos;s record. Other steps will use it.
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={busy || stale} className="space-y-4">
          {plan.locations.map((typed, i) => {
            const r = rows[i];
            const live = details.locations.find((l) => l.id === r.target);
            const zone = typed.timezone ?? live?.timezone ?? details.timezone;
            return (
              <section key={i} className="space-y-3 rounded-lg border p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold">
                    {typed.typedName || "Location with no name typed"}
                  </h3>
                  <select
                    value={r.target}
                    onChange={(e) => setRow(i, { target: e.target.value })}
                    aria-label={`Which location is ${typed.typedName || "this"}?`}
                    className="h-9 max-w-full rounded-md border bg-card px-2 text-sm"
                  >
                    {!r.target && <option value="">Which location is this?</option>}
                    {details.locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        Same as {l.name}
                      </option>
                    ))}
                    <option value={NEW}>Add as a new location</option>
                    <option value={SKIP}>Don&apos;t save this one</option>
                  </select>
                </div>
                {typed.match.status === "unclear" && !r.target && (
                  <p className="flex items-start gap-1.5 text-warning">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    This looks like a location you already have. Please choose.
                  </p>
                )}
                {r.target !== SKIP && r.target && (
                  <>
                    <p className="text-muted-foreground">
                      Time zone: {timezoneToText(zone)}
                      {live && live.timezone !== zone && ` (now ${timezoneToText(live.timezone)})`}
                      {!typed.timezone && !live && " (the client's default, please check)"}
                    </p>
                    {(typed.address || typed.phone || typed.serviceIds || typed.closures) && (
                      <dl className="space-y-1">
                        <Change label="Address" now={live?.address} next={typed.address} />
                        <Change label="Phone" now={live?.phone} next={typed.phone} />
                        {typed.closures && (
                          <Change
                            label="Closed on"
                            now={live?.hours?.closures.map((c) => c.date).join(", ")}
                            next={typed.closures.map((c) => c.date).join(", ") || "No dates"}
                          />
                        )}
                        {typed.serviceIds && (
                          <Change
                            label="Services here"
                            now={live && serviceList(live.serviceIds)}
                            next={serviceList(typed.serviceIds)}
                          />
                        )}
                      </dl>
                    )}
                    {typed.unknownServices.length > 0 && (
                      <p className="flex items-start gap-1.5 text-warning">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        Not on record yet: {typed.unknownServices.join(", ")}. Review &ldquo;Your
                        services&rdquo; first, then this step, so they&apos;re included.
                      </p>
                    )}
                    {typed.hoursText && (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Box title="Client typed">
                          <p className="whitespace-pre-wrap">{typed.hoursText}</p>
                        </Box>
                        <Box title="Live now">
                          {live?.hours
                            ? describeWeek(live.hours.weekly).map((l) => <div key={l}>{l}</div>)
                            : "Not set"}
                        </Box>
                      </div>
                    )}
                    {typed.hoursText &&
                      (r.editing ? (
                        <HoursEditor
                          value={{ weekly: r.weekly ?? emptyHours().weekly, closures: [] }}
                          onChange={(h) => setRow(i, { weekly: h.weekly })}
                          hideClosures
                        />
                      ) : r.weekly ? (
                        <Box title="Will be saved as" strong>
                          {describeWeek(r.weekly).map((l) => (
                            <div key={l}>{l}</div>
                          ))}
                          {typed.notMentioned.length > 0 && (
                            <p className="mt-1 text-warning">
                              They didn&apos;t mention{" "}
                              {typed.notMentioned.map((d) => WEEKDAY_LABELS[d]).join(", ")}, so
                              it&apos;s saved as closed.
                            </p>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            className="mt-2"
                            onClick={() => setRow(i, { editing: true })}
                          >
                            Correct the hours
                          </Button>
                        </Box>
                      ) : (
                        <div className="space-y-2">
                          <p className="flex items-start gap-1.5 text-warning">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                            These hours aren&apos;t clear enough to read automatically.
                          </p>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setRow(i, { editing: true })}
                          >
                            Enter the hours
                          </Button>
                        </div>
                      ))}
                  </>
                )}
              </section>
            );
          })}

          {plan.settings && (
            <dl className="space-y-1 rounded-lg border p-4 text-sm">
              {plan.settings.voice !== undefined && (
                <Change
                  label="AI voice"
                  now={details.settings?.voice}
                  next={plan.settings.voice ?? "DABR picks"}
                />
              )}
              {plan.settings.languages && (
                <Change
                  label="Languages"
                  now={details.settings?.languages.join(", ")}
                  next={plan.settings.languages.join(", ")}
                />
              )}
            </dl>
          )}

          {plan.services.length > 0 && (
            <section className="space-y-2 rounded-lg border p-4 text-sm">
              <h3 className="font-semibold">Services</h3>
              {plan.services.map((s, i) => {
                const live = details.services.find((x) => x.id === s.id);
                return (
                  <label key={i} className="flex items-start gap-2">
                    <Checkbox
                      className="mt-0.5"
                      checked={services[i].save}
                      onCheckedChange={(v) =>
                        setServices((all) =>
                          all.map((x, j) => (j === i ? { ...x, save: v === true } : x)),
                        )
                      }
                    />
                    <span>
                      <span className="font-medium">{s.name}</span>{" "}
                      {live ? (
                        <>
                          {(
                            [
                              ["price", live.price_note, s.priceNote],
                              ["description", live.description, s.description],
                              ["note", live.anything_else, s.anythingElse],
                            ] as const
                          )
                            .filter(([, now, next]) => next && next !== now)
                            .map(([what, now, next]) => (
                              <span key={what} className="block">
                                {what}{" "}
                                <del className="text-muted-foreground">{now ?? "not set"}</del>{" "}
                                {next}
                              </span>
                            ))}
                        </>
                      ) : (
                        <span className="text-muted-foreground">
                          new{s.priceNote ? ` · ${s.priceNote}` : ""}
                          {s.description ? ` · ${s.description}` : ""}
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
              {newServices && (
                <label className="flex items-center gap-2 border-t pt-3">
                  <Checkbox
                    checked={everywhere}
                    onCheckedChange={(v) => setEverywhere(v === true)}
                  />
                  Offer the new services at every location
                </label>
              )}
            </section>
          )}
        </fieldset>

        {sameTwice && (
          <FormError>Two entries point at the same location. Skip one of them.</FormError>
        )}
        {error && <FormError>{error}</FormError>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {stale ? "Close and start again" : "Cancel"}
          </Button>
          {!stale && (
            <Button onClick={save} disabled={busy || undecided || sameTwice || needHours}>
              {busy && <Loader2 className="animate-spin" />} Save and mark reviewed
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** One detail: what's live now, struck through, and what replaces it. */
function Change({
  label,
  now,
  next,
}: {
  label: string;
  now: string | null | undefined;
  next: string | null;
}) {
  if (next === null) return null;
  return (
    <div className="flex flex-wrap gap-x-2">
      <dt className="text-muted-foreground">{label}:</dt>
      <dd>
        {now && <del className="mr-1.5 text-muted-foreground">{now}</del>}
        {next}
      </dd>
    </div>
  );
}

function Box({
  title,
  strong,
  children,
}: {
  title: string;
  strong?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={strong ? "rounded-md bg-brand-soft p-3" : "rounded-md bg-muted/50 p-3"}>
      <div className="mb-1 text-xs font-semibold text-muted-foreground">{title}</div>
      {children}
    </div>
  );
}
