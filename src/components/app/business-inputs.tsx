import { createContext, useContext } from "react";
import { Check } from "lucide-react";
import { emptyHours, HoursEditor } from "@/components/app/hours-editor";
import { Checkbox } from "@/components/ui/checkbox";
import type { AiOption } from "@/lib/ai-options";
import {
  NO_SERVICES,
  parseHours,
  PICK_FOR_ME,
  type RequirementField,
} from "@/lib/requirement-content";
import { TIMEZONE_LABELS } from "@/lib/shared-details";
import { cn } from "@/lib/utils";

/** Lists the business steps choose from. */
export const BusinessOptions = createContext<{ services: string[]; options: AiOption[] }>({
  services: [],
  options: [],
});

const TYPES = ["hours", "timezone", "services", "voice", "languages"];
export const isBusinessInput = (f: RequirementField) => TYPES.includes(f.inputType);

/** The answer boxes that know about hours, services, voices and languages. */
export function BusinessInput({
  id,
  field: f,
  value,
  onChange,
  siblings = [],
}: {
  id: string;
  field: RequirementField;
  value: string;
  onChange: (v: string) => void;
  /** The other entries of the same list, to copy hours from. */
  siblings?: Array<Record<string, string>>;
}) {
  const { services, options } = useContext(BusinessOptions);

  if (f.inputType === "timezone")
    return (
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 w-full rounded-md border bg-card px-3 text-sm"
      >
        <option value="">Choose…</option>
        {TIMEZONE_LABELS.map((z) => (
          <option key={z}>{z}</option>
        ))}
        {value && !TIMEZONE_LABELS.includes(value) && <option>{value}</option>}
      </select>
    );

  if (f.inputType === "hours") {
    const others = siblings.filter((s) => parseHours(s[f.key]));
    return (
      <div className="space-y-2">
        {others.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {others.map((s, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onChange(s[f.key])}
                className="rounded-lg border bg-card px-3 py-1.5 text-xs font-medium hover:bg-muted"
              >
                Copy hours from {s.location || "the other location"}
              </button>
            ))}
          </div>
        )}
        <HoursEditor
          value={parseHours(value) ?? emptyHours()}
          onChange={(h) => onChange(JSON.stringify(h))}
        />
      </div>
    );
  }

  if (f.inputType === "services") {
    if (services.length === 0)
      return (
        <p className="text-sm text-muted-foreground">
          All of them. Fill in &ldquo;Your services&rdquo; first if this location offers only some.
        </p>
      );
    // Nothing stored means everything is offered, so new services are included too.
    const on = (s: string) => !value || value.split("\n").includes(s);
    const toggle = (s: string) => {
      const next = services.filter((x) => (x === s ? !on(x) : on(x)));
      onChange(next.length === services.length ? "" : next.length ? next.join("\n") : NO_SERVICES);
    };
    return (
      <div className="space-y-2">
        {services.map((s) => (
          <label key={s} className="flex items-center gap-2 text-sm">
            <Checkbox checked={on(s)} onCheckedChange={() => toggle(s)} /> {s}
          </label>
        ))}
      </div>
    );
  }

  const choices = options.filter((o) =>
    f.inputType === "voice" ? o.kind === "voice" : o.kind === "language",
  );

  if (f.inputType === "languages") {
    const picked = value.split("\n").filter(Boolean);
    return (
      <div className="flex flex-wrap gap-2">
        {choices.map((o) => {
          const on = picked.includes(o.name);
          return (
            <button
              key={o.id}
              type="button"
              aria-pressed={on}
              onClick={() =>
                onChange((on ? picked.filter((x) => x !== o.name) : [...picked, o.name]).join("\n"))
              }
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm",
                on ? "border-primary bg-brand-soft font-medium text-primary" : "bg-card",
              )}
            >
              {on && <Check className="h-4 w-4" />} {o.name}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="space-y-2" role="radiogroup" aria-label={f.label}>
      {[{ id: "pick", name: PICK_FOR_ME, detail: "", sample_url: null }, ...choices].map((o) => (
        <div
          key={o.id}
          className={cn(
            "flex flex-wrap items-center gap-3 rounded-lg border px-3.5 py-2.5",
            value === o.name && "border-primary bg-brand-soft",
          )}
        >
          <button
            type="button"
            role="radio"
            aria-checked={value === o.name}
            onClick={() => onChange(o.name)}
            className="min-w-0 flex-1 text-left text-sm"
          >
            <span className="font-medium">{o.name}</span>
            {o.detail && <span className="block text-xs text-muted-foreground">{o.detail}</span>}
          </button>
          {o.sample_url && (
            <audio
              controls
              preload="none"
              src={o.sample_url}
              className="h-9 w-56"
              aria-label={`Sample of ${o.name}`}
            />
          )}
        </div>
      ))}
    </div>
  );
}
