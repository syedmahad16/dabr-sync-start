import { GATE_LABELS, MODULE_LABELS, STATUS_LABELS, gateIndex, type GateKey } from "@/lib/domain";
import {
  displayValue,
  getRequirementContent,
  parseGroup,
  type RequirementField,
} from "@/lib/requirement-content";
import type { EvidenceRow, RequirementRow } from "@/lib/types";

/** Builds the admin "all questions" export (questions only, or with the client's answers). */
export type ExportField = { label: string; detail?: string; answer?: string[] };
export type ExportQuestion = {
  id: string;
  title: string;
  intro: string;
  gate: string;
  module: string;
  status: string;
  custom: boolean;
  fields: ExportField[];
  steps: string[];
  note?: string;
  stuck?: boolean;
  answeredAt?: string;
};

/** "Options: A / B / C" or "Per location: Name, Number..." for the questions-only version. */
function fieldDetail(f: RequirementField): string | undefined {
  if (f.inputType === "group" && f.subfields?.length)
    return `For each ${(f.itemLabel ?? "entry").toLowerCase()}: ${f.subfields
      .map((s) => s.label + (s.options?.length ? ` (${s.options.join(" / ")})` : ""))
      .join("; ")}`;
  if (f.options?.length) return `Options: ${f.options.join(" / ")}`;
  return f.hint;
}

/** The client's answer to one field, as printable lines. */
function fieldAnswer(f: RequirementField, raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return [];
  if (f.inputType === "group") {
    const rows = parseGroup(raw);
    if (!rows.length) return [raw];
    return rows.map((row, i) => {
      const parts = (f.subfields ?? [])
        .map((s) =>
          row[s.key] ? `${s.label}: ${displayValue(s, row[s.key]).replace(/\n/g, ", ")}` : "",
        )
        .filter(Boolean);
      return `${f.itemLabel ?? "Entry"} ${i + 1}: ${parts.join("; ") || "(empty)"}`;
    });
  }
  return [displayValue(f, raw)];
}

export function buildExport(
  reqs: RequirementRow[],
  evidence: Map<string, EvidenceRow>,
  withAnswers: boolean,
): ExportQuestion[] {
  return reqs
    .filter((r) => r.owner === "client")
    .sort(
      (a, b) =>
        gateIndex(a.gate) - gateIndex(b.gate) ||
        (a.module === "core" ? -1 : 0) - (b.module === "core" ? -1 : 0),
    )
    .map((r) => {
      const content = getRequirementContent(r.template_key, {
        description: r.description,
        fields: r.fields,
        type: r.type,
      });
      const ev = withAnswers ? evidence.get(r.id) : undefined;
      const payload = (ev?.payload ?? {}) as {
        value?: string;
        fields?: Record<string, string>;
        stuck?: boolean;
      };
      const answers = payload.fields ?? {};
      const fields: ExportField[] = (content.fields ?? []).map((f) => ({
        label: f.label + (f.optional ? " (optional)" : ""),
        detail: fieldDetail(f),
        answer: withAnswers ? fieldAnswer(f, answers[f.key]) : undefined,
      }));
      // Access, approvals and fieldless questions: the "answer" is the confirmation or note.
      const note = (payload.value ?? "").trim();
      return {
        id: r.id,
        title: r.title,
        intro: r.type === "approval" && content.review ? content.review : content.why,
        gate: r.gate,
        module: r.module,
        status: STATUS_LABELS[r.status as keyof typeof STATUS_LABELS] ?? r.status,
        custom: r.source === "custom",
        fields,
        steps: r.type === "access" ? (content.steps ?? []) : [],
        note: withAnswers && note ? note : undefined,
        stuck: withAnswers ? Boolean(payload.stuck) : undefined,
        answeredAt: ev?.created_at,
      };
    });
}

function csvCell(v: string): string {
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function questionsToCsv(questions: ExportQuestion[], withAnswers: boolean): string {
  const header = ["Stage", "Feature", "Question", "Field", withAnswers ? "Answer" : "Details"];
  if (withAnswers) header.push("Status", "Answered on");
  const rows: string[][] = [header];
  for (const q of questions) {
    const base = [
      GATE_LABELS[q.gate as GateKey] ?? q.gate,
      MODULE_LABELS[q.module] ?? q.module,
      q.title,
    ];
    const extra = withAnswers
      ? [q.status, q.answeredAt ? new Date(q.answeredAt).toLocaleDateString() : ""]
      : [];
    if (q.fields.length === 0) {
      rows.push([...base, "", withAnswers ? (q.note ?? "") : q.intro, ...extra]);
      continue;
    }
    for (const f of q.fields)
      rows.push([
        ...base,
        f.label,
        withAnswers ? (f.answer ?? []).join("\n") : (f.detail ?? ""),
        ...extra,
      ]);
    if (withAnswers && q.note) rows.push([...base, "Client note", q.note, ...extra]);
  }
  // BOM so Excel opens the accents and dashes correctly.
  return "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
}
