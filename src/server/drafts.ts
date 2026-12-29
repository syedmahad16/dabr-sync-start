import { z } from "zod";
import { parseGroup } from "@/lib/requirement-content";
import { looksLikeSecret } from "@/lib/secret-check";
import type { StepDraft } from "@/lib/types";
import { assertNotArchived, getServiceSupabase, NOT_AVAILABLE_MESSAGE } from "@/server/db";

const draftSchema = z.object({
  projectId: z.string().uuid(),
  requirementId: z.string().uuid(),
  fields: z.record(z.string().max(80), z.string().max(20_000)),
  value: z.string().max(10_000),
  stuck: z.boolean(),
  /** The version this person's page started from; 0 when there was no draft. */
  base: z.number().int().min(0),
});
export type SaveDraftInput = z.input<typeof draftSchema>;

export type SaveDraftResult =
  | { status: "saved"; version: number }
  /** The same person saved it somewhere else in the meantime. */
  | { status: "conflict"; draft: StepDraft }
  /** Looks like a password or card number, which we never keep. */
  | { status: "secret" }
  /** The step was submitted or finished in the meantime. */
  | { status: "closed" };

/** Every separate piece of text, with lists taken apart. */
const texts = (fields: Record<string, string>, value: string) => [
  value,
  ...Object.values(fields).flatMap((v) =>
    v.trim().startsWith("[") ? parseGroup(v).flatMap((row) => Object.values(row).map(String)) : [v],
  ),
];

const COLUMNS = "requirement_id, fields, value, stuck, version";

export async function saveDraftFn(input: {
  data: SaveDraftInput;
  userId: string;
}): Promise<SaveDraftResult> {
  const { projectId, requirementId, base, ...content } = draftSchema.parse(input.data);
  if (texts(content.fields, content.value).some(looksLikeSecret)) return { status: "secret" };
  const supabase = getServiceSupabase();
  await assertNotArchived(supabase, projectId, NOT_AVAILABLE_MESSAGE);
  const { data: req, error } = await supabase
    .from("requirements")
    .select("status, owner")
    .eq("id", requirementId)
    .eq("project_id", projectId)
    .maybeSingle();
  if (error) throw error;
  if (!req || req.owner !== "client") throw new Error("This step was not found.");
  if (!["requested", "not_started", "rejected"].includes(req.status)) return { status: "closed" };

  const row = { ...content, updated_at: new Date().toISOString() };
  const table = () => supabase.from("requirement_drafts");
  if (base === 0) {
    const { error: insertErr } = await table().insert({
      ...row,
      requirement_id: requirementId,
      user_id: input.userId,
      project_id: projectId,
    });
    if (!insertErr) return { status: "saved", version: 1 };
    if (insertErr.code !== "23505") throw insertErr;
  } else {
    // Only saves over the version this page has seen.
    const { data: saved, error: updateErr } = await table()
      .update({ ...row, version: base + 1 })
      .eq("requirement_id", requirementId)
      .eq("user_id", input.userId)
      .eq("version", base)
      .select("version");
    if (updateErr) throw updateErr;
    if (saved?.length) return { status: "saved", version: base + 1 };
  }
  const { data: other, error: readErr } = await table()
    .select(COLUMNS)
    .eq("requirement_id", requirementId)
    .eq("user_id", input.userId)
    .maybeSingle();
  if (readErr) throw readErr;
  // Gone: it was submitted from another device and sent back since.
  if (!other) return saveDraftFn({ ...input, data: { ...input.data, base: 0 } });
  return { status: "conflict", draft: other as StepDraft };
}

/** This person's drafts, and which steps someone else has started. */
export async function draftsForPortal(
  projectId: string,
  userId: string,
): Promise<{ mine: StepDraft[]; startedByOthers: string[] }> {
  const { data, error } = await getServiceSupabase()
    .from("requirement_drafts")
    .select(`${COLUMNS}, user_id`)
    .eq("project_id", projectId);
  if (error) throw error;
  const rows = data ?? [];
  return {
    mine: rows
      .filter((r) => r.user_id === userId)
      .map(({ user_id: _, ...draft }) => draft as StepDraft),
    startedByOthers: Array.from(
      new Set(rows.filter((r) => r.user_id !== userId).map((r) => String(r.requirement_id))),
    ),
  };
}

export async function clearDraft(requirementId: string, userId: string): Promise<void> {
  const { error } = await getServiceSupabase()
    .from("requirement_drafts")
    .delete()
    .eq("requirement_id", requirementId)
    .eq("user_id", userId);
  // The answer itself is already in; a leftover draft must not look like a failure.
  if (error) console.warn("[drafts] couldn't clear", error.message);
}
