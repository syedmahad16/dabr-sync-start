import { createContext, useContext, useState, type FormEvent, type ReactNode } from "react";
import { ChevronDown, Clock, Loader2, MapPin, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/app/auth-card";
import { Chip, Panel } from "@/components/app/bits";
import { emptyHours, HoursEditor } from "@/components/app/hours-editor";
import { Button } from "@/components/ui/button";
import { Link } from "@tanstack/react-router";
import { Checkbox } from "@/components/ui/checkbox";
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
import {
  saveDetailFn,
  type ClientRecord,
  type LocationRecord,
  type SaveDetailInput,
  type ServiceRecord,
} from "@/functions/business-details";
import { describeWeek, type LocationDetails, type ServiceDetails } from "@/lib/business-details";
import { cn } from "@/lib/utils";

type Editing =
  | { kind: "location"; row: LocationRecord | null }
  | { kind: "hours"; row: LocationRecord }
  | { kind: "service"; row: ServiceRecord | null };

const COMMON_TIMEZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Phoenix",
  "America/Los_Angeles",
  "America/Anchorage",
  "Pacific/Honolulu",
];
const OTHER_TIMEZONES = Intl.supportedValuesOf("timeZone").filter(
  (z) => !COMMON_TIMEZONES.includes(z),
);
const zoneName = (z: string) => z.replace(/_/g, " ");

const locationValue = (l: LocationRecord): LocationDetails => ({
  name: l.name,
  address: l.address,
  phone: l.phone,
  timezone: l.timezone,
  active: l.active,
});
const serviceValue = (s: ServiceRecord): ServiceDetails => ({
  name: s.name,
  description: s.description,
  price_note: s.price_note,
  anything_else: s.anything_else,
  active: s.active,
});

export type DetailsRecord = Pick<ClientRecord, "locations" | "services" | "settings"> & {
  client: { id: string; timezone: string };
};
type Save = (data: SaveDetailInput) => Promise<{ error: string | null }>;

/** How the client's own page differs: edits are collected and sent as a request. */
export interface ClientMode {
  save: Save;
  /** "kind:id" of details waiting for DABR, with the request they're in. */
  requested: ReadonlyMap<string, string>;
  /** "kind:id" of edits not sent yet. */
  unsent: ReadonlySet<string>;
}

const Mode = createContext<ClientMode | null>(null);
const staffSave: Save = (data) => saveDetailFn({ data });

function useDetail(kind: SaveDetailInput["kind"], id: string) {
  const mode = useContext(Mode);
  const key = `${kind}:${id}`;
  return { ticketId: mode?.requested.get(key), unsent: mode?.unsent.has(key) ?? false };
}

/** "Change requested" or "Not sent yet" next to a detail. Nothing for staff. */
function DetailTag({ kind, id }: { kind: SaveDetailInput["kind"]; id: string }) {
  const { ticketId, unsent } = useDetail(kind, id);
  if (ticketId)
    return (
      <Link to="/requests/$ticketId" params={{ ticketId }}>
        <Chip tone="info">Change requested</Chip>
      </Link>
    );
  return unsent ? <Chip tone="warning">Not sent yet</Chip> : null;
}

/**
 * Locations, hours and services for one client. For staff every save is live
 * and versioned. With clientMode, nothing is live until DABR finishes it.
 */
export function BusinessDetails({
  record,
  onSaved,
  clientMode,
}: {
  record: DetailsRecord;
  onSaved: () => Promise<unknown>;
  clientMode?: ClientMode;
}) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const activeServices = record.services.filter((s) => s.active);

  return (
    <Mode.Provider value={clientMode ?? null}>
      <div className="space-y-5">
        <Panel
          title="Locations"
          description="Hours and services are set for each location."
          actions={
            <Button size="sm" onClick={() => setEditing({ kind: "location", row: null })}>
              <Plus /> Add location
            </Button>
          }
          bodyClassName="p-0"
        >
          {record.locations.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">No locations yet.</p>
          ) : (
            <ul className="divide-y">
              {record.locations.map((l) => (
                <LocationRow
                  key={l.id}
                  clientId={record.client.id}
                  location={l}
                  services={activeServices}
                  startOpen={record.locations.length === 1}
                  onEdit={setEditing}
                  onSaved={onSaved}
                />
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="Services"
          description="Change a service here and it changes everywhere it's offered."
          actions={
            <Button size="sm" onClick={() => setEditing({ kind: "service", row: null })}>
              <Plus /> Add service
            </Button>
          }
          bodyClassName="p-0"
        >
          {record.services.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">No services yet.</p>
          ) : (
            <ul className="divide-y">
              {record.services.map((s) => {
                const at = record.locations.filter((l) => l.active && l.serviceIds.includes(s.id));
                return (
                  <li key={s.id} className="flex items-start gap-3 px-5 py-3">
                    <div className="min-w-0 flex-1 text-sm">
                      <span className={cn("font-medium", !s.active && "text-muted-foreground")}>
                        {s.name}
                      </span>{" "}
                      {!s.active && <Chip>Switched off</Chip>}{" "}
                      <DetailTag kind="service" id={s.id} />
                      {s.description && (
                        <p className="mt-0.5 whitespace-pre-wrap text-muted-foreground">
                          {s.description}
                        </p>
                      )}
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {[
                          s.price_note,
                          at.length
                            ? `At ${at.map((l) => l.name).join(", ")}`
                            : "Not at any location",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={clientMode?.requested.has(`service:${s.id}`)}
                      onClick={() => setEditing({ kind: "service", row: s })}
                      aria-label={`Edit ${s.name}`}
                    >
                      <Pencil /> Edit
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel
          title="AI voice and languages"
          description={
            clientMode
              ? "To change these, send us a request."
              : "From the client's onboarding answers."
          }
        >
          <p className="text-sm">
            Voice: {record.settings?.voice ?? "DABR picks"} · Languages:{" "}
            {record.settings?.languages.join(", ") || "Not set"}
          </p>
        </Panel>

        {editing && (
          <EditDialog
            key={`${editing.kind}:${editing.row?.id ?? "new"}`}
            record={record}
            editing={editing}
            onClose={() => setEditing(null)}
            onSaved={onSaved}
          />
        )}
      </div>
    </Mode.Provider>
  );
}

function LocationRow({
  clientId,
  location: l,
  services,
  startOpen,
  onEdit,
  onSaved,
}: {
  clientId: string;
  location: LocationRecord;
  services: ServiceRecord[];
  startOpen: boolean;
  onEdit: (e: Editing) => void;
  onSaved: () => Promise<unknown>;
}) {
  const save = useContext(Mode)?.save ?? staffSave;
  const isClient = useContext(Mode) !== null;
  const requested = {
    location: useDetail("location", l.id).ticketId,
    hours: useDetail("hours", l.id).ticketId,
    services: useDetail("location_services", l.id).ticketId,
  };
  const [open, setOpen] = useState(startOpen);
  const [ticked, setTicked] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState(false);
  const current = ticked ?? new Set(l.serviceIds);
  const changed =
    current.size !== l.serviceIds.length || l.serviceIds.some((id) => !current.has(id));

  async function saveServices() {
    setBusy(true);
    try {
      const res = await save({
        clientId,
        kind: "location_services",
        id: l.id,
        value: [...current],
        expected: l.serviceIds,
      });
      if (res.error) toast.error(res.error);
      else if (!isClient) toast.success(`Services saved for ${l.name}`);
      await onSaved();
      setTicked(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <li>
      <div className="flex items-center gap-2 px-5 py-3">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <ChevronDown
            className={cn(
              "h-4 w-4 shrink-0 text-muted-foreground transition",
              open && "rotate-180",
            )}
          />
          <span className="min-w-0">
            <span
              className={cn(
                "block truncate text-sm font-medium",
                !l.active && "text-muted-foreground",
              )}
            >
              {l.name} {!l.active && <Chip>Switched off</Chip>}
            </span>
            {l.address && (
              <span className="block truncate text-xs text-muted-foreground">{l.address}</span>
            )}
          </span>
        </button>
        <DetailTag kind="location" id={l.id} />
        <Button
          size="sm"
          variant="ghost"
          disabled={Boolean(requested.location)}
          onClick={() => onEdit({ kind: "location", row: l })}
          aria-label={`Edit ${l.name}`}
        >
          <Pencil /> Edit
        </Button>
      </div>
      {open && (
        <div className="grid gap-5 px-5 pb-5 pl-11 md:grid-cols-2">
          <div className="space-y-3 text-sm">
            <p className="flex items-start gap-2 text-muted-foreground">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {l.phone || "No phone number"} · {zoneName(l.timezone)}
              </span>
            </p>
            <div className="flex items-start gap-2">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <div>
                {l.hours ? (
                  <>
                    {describeWeek(l.hours.weekly).map((line) => (
                      <div key={line}>{line}</div>
                    ))}
                    {l.hours.closures.map((c) => (
                      <div key={c.date} className="text-muted-foreground">
                        Closed {c.date}
                        {c.note ? ` (${c.note})` : ""}
                      </div>
                    ))}
                  </>
                ) : (
                  <p className="text-muted-foreground">Hours not set</p>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={Boolean(requested.hours)}
                    onClick={() => onEdit({ kind: "hours", row: l })}
                  >
                    {l.hours ? "Change hours" : "Set hours"}
                  </Button>
                  <DetailTag kind="hours" id={l.id} />
                </div>
              </div>
            </div>
          </div>
          <fieldset disabled={busy || Boolean(requested.services)}>
            <legend className="mb-2 text-sm font-medium">
              Services offered here <DetailTag kind="location_services" id={l.id} />
            </legend>
            {services.length === 0 ? (
              <p className="text-sm text-muted-foreground">Add a service below first.</p>
            ) : (
              <div className="space-y-2">
                {services.map((s) => (
                  <label key={s.id} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={current.has(s.id)}
                      onCheckedChange={(on) => {
                        const next = new Set(current);
                        if (on) next.add(s.id);
                        else next.delete(s.id);
                        setTicked(next);
                      }}
                    />
                    {s.name}
                  </label>
                ))}
                {changed && (
                  <div className="flex gap-2 pt-1">
                    <Button size="sm" onClick={saveServices}>
                      {busy && <Loader2 className="animate-spin" />}{" "}
                      {isClient ? "Add to my changes" : "Save services"}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setTicked(null)}>
                      Cancel
                    </Button>
                  </div>
                )}
              </div>
            )}
          </fieldset>
        </div>
      )}
    </li>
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

function EditDialog({
  record,
  editing,
  onClose,
  onSaved,
}: {
  record: DetailsRecord;
  editing: Editing;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const mode = useContext(Mode);
  const save = mode?.save ?? staffSave;
  const clientId = record.client.id;
  const isNew = editing.row === null;
  const [id] = useState(() => editing.row?.id ?? crypto.randomUUID());
  const [location, setLocation] = useState<LocationDetails>(() =>
    editing.kind === "location" && editing.row
      ? locationValue(editing.row)
      : { name: "", address: "", phone: "", timezone: record.client.timezone, active: true },
  );
  const [service, setService] = useState<ServiceDetails>(() =>
    editing.kind === "service" && editing.row
      ? serviceValue(editing.row)
      : { name: "", description: "", price_note: "", anything_else: "", active: true },
  );
  const [hours, setHours] = useState(() =>
    editing.kind === "hours" && editing.row.hours ? editing.row.hours : emptyHours(),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const data: SaveDetailInput =
      editing.kind === "location"
        ? {
            clientId,
            id,
            kind: "location",
            value: location,
            expected: editing.row && locationValue(editing.row),
          }
        : editing.kind === "service"
          ? {
              clientId,
              id,
              kind: "service",
              value: service,
              expected: editing.row && serviceValue(editing.row),
            }
          : { clientId, id, kind: "hours", value: hours, expected: editing.row.hours };
    try {
      const res = await save(data);
      await onSaved();
      if (res.error) setError(res.error);
      else {
        if (!mode) toast.success("Saved");
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const title =
    editing.kind === "hours"
      ? `Hours at ${editing.row.name}`
      : isNew
        ? `Add a ${editing.kind}`
        : `Edit ${editing.row?.name}`;

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              {mode
                ? "Nothing changes yet. You can check everything before you send it to DABR."
                : "This is the live value. The old one stays in Activity, where you can undo it."}
            </DialogDescription>
          </DialogHeader>

          {editing.kind === "location" && (
            <>
              <Field id="loc-name" label="Name">
                <Input
                  id="loc-name"
                  required
                  value={location.name}
                  placeholder="e.g. Main Street"
                  onChange={(e) => setLocation({ ...location, name: e.target.value })}
                />
              </Field>
              <Field id="loc-address" label="Address">
                <Input
                  id="loc-address"
                  value={location.address ?? ""}
                  onChange={(e) => setLocation({ ...location, address: e.target.value })}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="loc-phone" label="Phone">
                  <Input
                    id="loc-phone"
                    type="tel"
                    value={location.phone ?? ""}
                    onChange={(e) => setLocation({ ...location, phone: e.target.value })}
                  />
                </Field>
                <Field id="loc-tz" label="Time zone">
                  <select
                    id="loc-tz"
                    value={location.timezone}
                    onChange={(e) => setLocation({ ...location, timezone: e.target.value })}
                    className="h-9 w-full rounded-md border bg-card px-2 text-sm"
                  >
                    <optgroup label="United States">
                      {COMMON_TIMEZONES.map((z) => (
                        <option key={z} value={z}>
                          {zoneName(z)}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Everywhere else">
                      {OTHER_TIMEZONES.map((z) => (
                        <option key={z} value={z}>
                          {zoneName(z)}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </Field>
              </div>
              {!isNew && (
                <ActiveToggle
                  label="This location is open for business"
                  checked={location.active}
                  onChange={(active) => setLocation({ ...location, active })}
                />
              )}
            </>
          )}

          {editing.kind === "service" && (
            <>
              <Field id="svc-name" label="Name">
                <Input
                  id="svc-name"
                  required
                  value={service.name}
                  onChange={(e) => setService({ ...service, name: e.target.value })}
                />
              </Field>
              <Field id="svc-desc" label="Description">
                <Textarea
                  id="svc-desc"
                  rows={3}
                  value={service.description ?? ""}
                  onChange={(e) => setService({ ...service, description: e.target.value })}
                />
              </Field>
              <Field id="svc-price" label="Price note">
                <Input
                  id="svc-price"
                  value={service.price_note ?? ""}
                  placeholder="e.g. From $40, varies by length"
                  onChange={(e) => setService({ ...service, price_note: e.target.value })}
                />
              </Field>
              <Field id="svc-else" label="Anything else we should know">
                <Textarea
                  id="svc-else"
                  rows={2}
                  value={service.anything_else ?? ""}
                  onChange={(e) => setService({ ...service, anything_else: e.target.value })}
                />
              </Field>
              {!isNew && (
                <ActiveToggle
                  label="This service is offered"
                  checked={service.active}
                  onChange={(active) => setService({ ...service, active })}
                />
              )}
            </>
          )}

          {editing.kind === "hours" && <HoursEditor value={hours} onChange={setHours} />}

          {error && <FormError>{error}</FormError>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />} {mode ? "Add to my changes" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ActiveToggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <Checkbox checked={checked} onCheckedChange={(v) => onChange(v === true)} />
      {label}
    </label>
  );
}
