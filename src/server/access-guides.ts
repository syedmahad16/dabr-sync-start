import { z } from "zod";
import { guideSchema, type AccessGuide, type GuideInput } from "@/lib/access-guides";
import { getServiceSupabase } from "@/server/db";

export async function listGuides(onlyActive: boolean): Promise<AccessGuide[]> {
  let query = getServiceSupabase()
    .from("access_guides")
    .select("id, step, provider, link, instructions, source_url, checked_on, active")
    .order("step")
    .order("provider");
  if (onlyActive) query = query.eq("active", true);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as AccessGuide[];
}

export async function saveGuideFn(input: {
  data: { id: string | null; guide: GuideInput };
}): Promise<{ error: string | null }> {
  const id = z.string().uuid().nullable().parse(input.data.id);
  const parsed = guideSchema.safeParse(input.data.guide);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const table = getServiceSupabase().from("access_guides");
  const { error } = id
    ? await table.update(parsed.data).eq("id", id)
    : await table.insert(parsed.data);
  if (error?.code === "23505") return { error: "That provider already has a guide for this step." };
  if (error) throw error;
  return { error: null };
}

const paymentSchema = z.object({
  clientId: z.string().uuid(),
  url: z
    .string()
    .trim()
    .max(1000)
    .refine((v) => !v || /^https:\/\/\S+$/i.test(v), "The link must start with https://"),
});

/** The page outside this app where a client pays. Empty removes it. */
export async function setPaymentLinkFn(input: {
  data: { clientId: string; url: string };
}): Promise<{ error: string | null }> {
  const parsed = paymentSchema.safeParse(input.data);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { error } = await getServiceSupabase()
    .from("clients")
    .update({ payment_url: parsed.data.url || null })
    .eq("id", parsed.data.clientId);
  if (error) throw error;
  return { error: null };
}
