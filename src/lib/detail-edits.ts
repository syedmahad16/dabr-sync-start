import type { LocationRecord, ServiceRecord } from "@/server/business-details";
import { canonical, DETAIL_SCHEMAS, type DetailKind } from "@/lib/business-details";

/** Edits a client has made but not sent, by "kind:id". */
export interface DetailEdit {
  kind: Exclude<DetailKind, "settings">;
  id: string;
  value: unknown;
  /** The live value when they started. */
  expected: unknown;
}
export type DetailEdits = ReadonlyMap<string, DetailEdit>;

/** Adds one edit. Putting a value back to what it was removes the edit. */
export function addEdit(
  edits: DetailEdits,
  edit: DetailEdit,
): { edits: DetailEdits; error: string | null } {
  const parsed = DETAIL_SCHEMAS[edit.kind].safeParse(edit.value);
  if (!parsed.success) return { edits, error: parsed.error.issues[0].message };
  const key = `${edit.kind}:${edit.id}`;
  // The first edit saw the live value; later ones saw our own edit.
  const expected = edits.has(key) ? edits.get(key)!.expected : (edit.expected ?? null);
  const next = new Map(edits);
  if (canonical(parsed.data) === canonical(expected)) next.delete(key);
  else next.set(key, { ...edit, value: parsed.data, expected });
  return { edits: next, error: null };
}

/** The live details with the unsent edits on top, as the client expects to see them. */
export function withEdits<T extends { locations: LocationRecord[]; services: ServiceRecord[] }>(
  record: T,
  edits: DetailEdits,
): T {
  const locations = new Map(record.locations.map((l) => [l.id, { ...l }]));
  const services = new Map(record.services.map((s) => [s.id, { ...s }]));
  for (const { kind, id, value } of edits.values())
    if (kind === "location")
      locations.set(id, {
        ...(locations.get(id) ?? { id, hours: null, serviceIds: [] }),
        ...(value as Omit<LocationRecord, "id" | "hours" | "serviceIds">),
      });
    else if (kind === "service") services.set(id, { id, ...(value as Omit<ServiceRecord, "id">) });
  for (const { kind, id, value } of edits.values()) {
    const l = locations.get(id);
    if (!l) continue;
    if (kind === "hours") l.hours = value as LocationRecord["hours"];
    if (kind === "location_services") l.serviceIds = value as string[];
  }
  return { ...record, locations: [...locations.values()], services: [...services.values()] };
}
