import { useEffect, useRef, useState } from "react";
import { Check, Loader2, MessageCircle, Send, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { FACT_CATALOG, RULEBOOK_SWITCHES } from "@/lib/fact-catalog";
import { MODULE_LABELS } from "@/lib/domain";
import {
  adminGuideChatFn,
  type GuideChange,
  type GuideContext,
  type GuideProposal,
  type GuideSources,
} from "@/functions/guide";

/** The guide conversation, kept with the onboarding draft. */
export const GUIDE_KEY = "dabr-admin-guide-v1";

const LABELS = new Map([...FACT_CATALOG, ...RULEBOOK_SWITCHES].map((f) => [f.key, f.label]));

/** Opens the guide from anywhere on the page, optionally with a question typed in. */
export function askGuide(prompt?: string, send = false) {
  window.dispatchEvent(new CustomEvent("dabr-guide", { detail: { prompt, send } }));
}

type Msg = {
  role: "admin" | "ai";
  text: string;
  proposal?: GuideProposal;
  status?: "pending" | "applied" | "dismissed" | "replaced";
};

const SUGGESTIONS: Record<string, string[]> = {
  "Review facts": [
    "Walk me through the rulebook switches. What does the scope say for each?",
    "Explain each conflict and what you'd pick",
    "What did this client actually buy?",
  ],
  "Client questions": [
    "Is anything in the scope not covered yet?",
    "Which switches could still be wrong?",
  ],
  Generate: ["Anything I should double-check before generating?"],
};

function describe(c: GuideChange): { label: string; detail: string } {
  if (c.type === "set_fact")
    return c.value === ""
      ? { label: `Clear ${LABELS.get(c.key) ?? c.key}`, detail: "" }
      : { label: `Set ${LABELS.get(c.key) ?? c.key}`, detail: `→ ${c.value}` };
  if (c.type === "resolve_conflict")
    return { label: `Resolve conflict: ${LABELS.get(c.key) ?? c.key}`, detail: `→ ${c.value}` };
  return {
    label: `${c.on ? "Add" : "Remove"} module: ${MODULE_LABELS[c.module] ?? c.module}`,
    detail: "",
  };
}

export function AdminGuide({
  step,
  getContext,
  onApply,
}: {
  step: string;
  getContext: () => { sources: GuideSources; context: GuideContext };
  /** Applies approved changes; returns notes about anything that couldn't be applied. */
  onApply: (changes: GuideChange[]) => string[];
}) {
  const [open, setOpen] = useState(false);
  // Read the saved chat while creating the state: loading it in an effect let the
  // empty starting list be saved over it first (effects run twice in development).
  const [msgs, setMsgs] = useState<Msg[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      return JSON.parse(window.localStorage.getItem(GUIDE_KEY) ?? "[]") as Msg[];
    } catch {
      return [];
    }
  });
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sendRef = useRef<(text: string) => void>(() => {});

  useEffect(() => {
    try {
      window.localStorage.setItem(GUIDE_KEY, JSON.stringify(msgs.slice(-40)));
    } catch {
      // Storage full: the chat just isn't kept.
    }
  }, [msgs]);
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [msgs, busy, open]);
  useEffect(() => {
    const onAsk = (e: Event) => {
      const d = (e as CustomEvent<{ prompt?: string; send?: boolean }>).detail ?? {};
      setOpen(true);
      if (d.prompt && d.send) sendRef.current(d.prompt);
      else if (d.prompt) setInput(d.prompt);
    };
    window.addEventListener("dabr-guide", onAsk);
    return () => window.removeEventListener("dabr-guide", onAsk);
  }, []);

  async function send(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    setInput("");
    const history = msgs.map((m) => ({
      role: m.role,
      text:
        m.proposal && m.status
          ? `${m.text}\n[Your proposal, ${m.status === "pending" ? "waiting for Mahad" : m.status}: ${m.proposal.changes
              .map((c) => {
                const d = describe(c);
                return `${d.label} ${d.detail}`;
              })
              .join("; ")}]`
          : m.text,
    }));
    setMsgs((prev) => [...prev, { role: "admin", text: message }]);
    setBusy(true);
    try {
      const { sources, context } = getContext();
      const res = await adminGuideChatFn({ data: { message, history, sources, context } });
      setMsgs((prev) => [
        ...prev.map((m) =>
          m.status === "pending" && res.proposal ? { ...m, status: "replaced" as const } : m,
        ),
        {
          role: "ai",
          text: res.reply,
          ...(res.proposal ? { proposal: res.proposal, status: "pending" as const } : {}),
        },
      ]);
    } catch (err) {
      setMsgs((prev) => [
        ...prev,
        {
          role: "ai",
          text: `I couldn't reach the AI: ${err instanceof Error ? err.message : "unknown error"}. Try again in a moment.`,
        },
      ]);
    } finally {
      setBusy(false);
    }
  }
  sendRef.current = send;

  function apply(i: number) {
    const p = msgs[i]?.proposal;
    if (!p) return;
    const notes = onApply(p.changes);
    setMsgs((prev) => prev.map((m, j) => (j === i ? { ...m, status: "applied" } : m)));
    if (notes.length) toast.warning(notes.join(" "), { duration: 8000 });
    else toast.success(`Applied ${p.changes.length} change${p.changes.length === 1 ? "" : "s"}`);
  }

  const suggestions = SUGGESTIONS[step] ?? SUGGESTIONS["Review facts"];

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-6 right-6 z-40 flex items-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground shadow-raised transition-transform hover:-translate-y-0.5 hover:bg-primary-hover"
          aria-label="Ask the onboarding guide"
        >
          <MessageCircle className="h-4 w-4" /> Ask AI
        </button>
      )}
      {open && (
        <div className="fixed bottom-6 right-6 z-40 flex h-[min(620px,calc(100vh-3rem))] w-[min(420px,calc(100vw-3rem))] flex-col overflow-hidden rounded-2xl border bg-card shadow-raised animate-fade-up">
          <div className="flex items-start gap-3 border-b bg-brand-soft px-4 py-3">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold">Onboarding guide</div>
              <div className="text-[11px] text-muted-foreground">
                Knows the scope, Q&amp;A and transcript. Changes wait for your Apply.
              </div>
            </div>
            {msgs.length > 0 && (
              <button
                type="button"
                onClick={() => setMsgs([])}
                className="text-[11px] text-muted-foreground hover:text-foreground"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-md p-1 text-muted-foreground hover:bg-card hover:text-foreground"
              aria-label="Close guide"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4 text-sm">
            {msgs.length === 0 && (
              <div className="space-y-2">
                <p className="text-muted-foreground">
                  Ask about anything on this page: what a switch does, what the documents say, or
                  which side of a conflict is right. When you&apos;re happy, ask me to make the
                  change and approve it.
                </p>
                {suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => send(s)}
                    className="block w-full rounded-xl border px-3 py-2 text-left text-xs hover:border-primary/40 hover:bg-brand-soft"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={cn("flex flex-col", m.role === "admin" && "items-end")}>
                <div
                  className={cn(
                    "max-w-[90%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5",
                    m.role === "admin"
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-foreground",
                  )}
                >
                  {m.text}
                </div>
                {m.proposal && (
                  <div className="mt-2 w-full rounded-xl border border-primary/30 bg-card p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">Proposed changes</span>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[10px] font-medium",
                          m.status === "pending"
                            ? "bg-brand-soft text-primary"
                            : m.status === "applied"
                              ? "bg-success-soft text-success"
                              : "bg-muted text-muted-foreground",
                        )}
                      >
                        {m.status === "pending"
                          ? "Waiting for you"
                          : m.status === "applied"
                            ? "Applied"
                            : m.status === "replaced"
                              ? "Replaced by a newer proposal"
                              : "Not applied"}
                      </span>
                    </div>
                    {m.proposal.summary && (
                      <p className="mt-1 text-muted-foreground">{m.proposal.summary}</p>
                    )}
                    <ul className="mt-2 space-y-1.5">
                      {m.proposal.changes.map((c, k) => {
                        const d = describe(c);
                        return (
                          <li key={k} className="rounded-lg bg-muted/60 px-2.5 py-1.5">
                            <div className="font-medium">
                              {d.label} <span className="font-normal">{d.detail}</span>
                            </div>
                            {c.reason && (
                              <div className="mt-0.5 text-muted-foreground">{c.reason}</div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    {m.status === "pending" && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button size="sm" onClick={() => apply(i)}>
                          <Check /> Apply
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setInput("About that proposal: ")}
                        >
                          Discuss
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setMsgs((prev) =>
                              prev.map((x, j) => (j === i ? { ...x, status: "dismissed" } : x)),
                            )
                          }
                        >
                          Not now
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
            {busy && (
              <div className="flex items-center gap-2 text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Reading the documents…
              </div>
            )}
          </div>

          <div className="border-t p-3">
            <div className="flex items-end gap-2">
              <Textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send(input);
                  }
                }}
                rows={2}
                placeholder="Ask about the switches, conflicts or scope…"
                className="min-h-0 resize-none text-sm"
              />
              <Button
                size="icon"
                className="h-10 w-10 shrink-0"
                disabled={busy || !input.trim()}
                onClick={() => send(input)}
                aria-label="Send to guide"
              >
                <Send />
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
