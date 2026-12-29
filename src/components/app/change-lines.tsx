import type { ChangeLines } from "@/lib/ticket-view";

/** Old and new side by side. */
export function ChangeList({ changes }: { changes: ChangeLines[] }) {
  return (
    <ul className="space-y-3">
      {changes.map((c) => (
        <li key={c.key} className="overflow-hidden rounded-xl border text-sm">
          <div className="border-b bg-muted/50 px-4 py-2 font-medium">{c.title}</div>
          <div className="grid divide-y sm:grid-cols-2 sm:divide-x sm:divide-y-0">
            <Side title="Now" lines={c.before} muted />
            <Side title="New" lines={c.after} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Side({ title, lines, muted }: { title: string; lines: string[]; muted?: boolean }) {
  return (
    <div className={muted ? "px-4 py-3 text-muted-foreground" : "px-4 py-3"}>
      <div className="mb-1 text-xs font-semibold text-muted-foreground">{title}</div>
      {lines.map((l, i) => (
        <div key={i} className="break-words">
          {l}
        </div>
      ))}
    </div>
  );
}
