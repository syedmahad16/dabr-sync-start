import { z } from "zod";
import { tierSchema, type Tier, type TierInput } from "@/lib/tiers";
import { getServiceSupabase } from "@/server/db";

const COLUMNS = "id, name, summary, modules, switches, deliverables, not_included, active";

export async function listTiersFn(): Promise<Tier[]> {
  const { data, error } = await getServiceSupabase().from("tiers").select(COLUMNS).order("name");
  if (error) throw error;
  return (data ?? []) as Tier[];
}

export async function getTier(id: string): Promise<Tier | null> {
  const { data, error } = await getServiceSupabase()
    .from("tiers")
    .select(COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data as Tier | null;
}

/** Adds a tier (no id) or changes one. Projects already made from it keep their own copy. */
export async function saveTierFn(input: {
  data: { id: string | null; tier: TierInput };
}): Promise<{ error: string | null }> {
  const id = z.string().uuid().nullable().parse(input.data.id);
  const parsed = tierSchema.safeParse(input.data.tier);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const row = { ...parsed.data, updated_at: new Date().toISOString() };
  const table = getServiceSupabase().from("tiers");
  const { error } = id ? await table.update(row).eq("id", id) : await table.insert(row);
  if (error?.code === "23505") return { error: "There's already a tier with that name." };
  if (error) throw error;
  return { error: null };
}
