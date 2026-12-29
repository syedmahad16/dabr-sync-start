import {
  displayValue,
  parseGroup,
  validateField,
  type RequirementField,
} from "@/lib/requirement-content";

export interface FormPage {
  title: string;
  fields: RequirementField[];
}

/**
 * Splits a step into pages with one focus each: a new page at every section
 * marker, and one for each repeatable list. Short steps stay on one page.
 */
export function splitIntoPages(fields: RequirementField[]): FormPage[] {
  const pages: FormPage[] = [];
  let open: FormPage | null = null; // the page simple boxes are being added to
  for (const f of fields) {
    if (f.inputType === "group") {
      pages.push({ title: f.section ?? f.label, fields: [f] });
      open = null;
    } else if (f.section || !open) {
      open = { title: f.section ?? (pages.length ? "A few more details" : f.label), fields: [f] };
      pages.push(open);
    } else {
      open.fields.push(f);
    }
  }
  return pages;
}

export const pageErrors = (page: FormPage, values: Record<string, string>) =>
  Object.fromEntries(page.fields.map((f) => [f.key, validateField(f, values[f.key] ?? "")]));

/** The first page that still needs something, or -1 when everything is filled in. */
export const firstUnfinished = (pages: FormPage[], values: Record<string, string>): number =>
  pages.findIndex((p) => Object.values(pageErrors(p, values)).some(Boolean));

/** An answer as readable lines, for the check-your-answers page. */
export function answerLines(f: RequirementField, value: string | undefined): string[] {
  if (f.inputType !== "group")
    return value?.trim() ? displayValue(f, value.trim()).split("\n") : [];
  return parseGroup(value).map((row) =>
    (f.subfields ?? [])
      .filter((sf) => row[sf.key]?.trim())
      .map((sf) => answerLines(sf, row[sf.key]).join(", "))
      .join(" · "),
  );
}
