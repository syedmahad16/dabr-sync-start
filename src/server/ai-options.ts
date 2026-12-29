import { z } from "zod";
import { aiOptionSchema, type AiOption, type AiOptionInput } from "@/lib/ai-options";
import { getServiceSupabase } from "@/server/db";

/** The voices and languages staff offer. Clients only get the ones switched on. */
export async function listAiOptions(onlyActive: boolean): Promise<AiOption[]> {
  let query = getServiceSupabase()
    .from("ai_options")
    .select("id, kind, name, detail, sample_url, active")
    .order("created_at")
    .order("name");
  if (onlyActive) query = query.eq("active", true);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as AiOption[];
}

export async function saveAiOptionFn(input: {
  data: { id: string | null; option: AiOptionInput };
}): Promise<{ error: string | null }> {
  const id = z.string().uuid().nullable().parse(input.data.id);
  const parsed = aiOptionSchema.safeParse(input.data.option);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const table = getServiceSupabase().from("ai_options");
  const { error } = id
    ? await table.update(parsed.data).eq("id", id)
    : await table.insert(parsed.data);
  if (error?.code === "23505") return { error: "That name is already on the list." };
  if (error) throw error;
  return { error: null };
}
