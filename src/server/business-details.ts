import { getServiceSupabase } from "@/server/db";
import {
  DETAIL_SCHEMAS,
  type DetailInput,
  type DetailKind,
  type DetailValue,
} from "@/lib/business-details";

export interface Actor {
  id: string | null;
  name: string;
}

export type ChangeResult =
  | { status: "saved"; version: number }
  | { status: "unchanged" }
  /** Someone changed it in the meantime. Nothing was saved. */
  | { status: "conflict"; current: unknown; restores?: unknown };

/**
 * The only way to change a client's business details. The database saves the
 * new value and its history entry together, and the app can't write to these
 * tables any other way.
 *
 * id: the location for "location", "hours" and "location_services", the service
 * for "service", the client for "settings". Use crypto.randomUUID() for new ones.
 * expected: the value the person was looking at (null if there was none). When
 * given and it no longer matches, nothing is saved and you get "conflict".
 */
export async function applyChange<K extends DetailKind>(change: {
  clientId: string;
  kind: K;
  id: string;
  value: DetailInput<K>;
  actor: Actor;
  ticketId?: string;
  expected?: DetailValue<K> | null;
}): Promise<ChangeResult> {
  const parsed = DETAIL_SCHEMAS[change.kind].safeParse(change.value);
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);
  const { data, error } = await getServiceSupabase().rpc("apply_change", {
    p_client: change.clientId,
    p_entity: change.kind,
    p_id: change.id,
    p_after: parsed.data,
    p_actor_id: change.actor.id,
    p_actor_name: change.actor.name,
    p_ticket: change.ticketId ?? null,
    p_check: change.expected !== undefined,
    p_expected: change.expected ?? null,
  });
  if (error) throw error;
  return data as ChangeResult;
}

/**
 * Restores the value from before one change, as a new history entry. If it was
 * changed again since, returns "conflict" with both values; show them to staff,
 * then call again with force to go ahead.
 */
export async function revertChange(input: {
  versionId: number;
  actor: Actor;
  force?: boolean;
  ticketId?: string;
}): Promise<ChangeResult> {
  const { data, error } = await getServiceSupabase().rpc("revert_change", {
    p_version: input.versionId,
    p_actor_id: input.actor.id,
    p_actor_name: input.actor.name,
    p_force: input.force ?? false,
    p_ticket: input.ticketId ?? null,
  });
  if (error) throw error;
  return data as ChangeResult;
}
