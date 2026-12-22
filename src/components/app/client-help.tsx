import { useEffect, useRef, useState } from "react";
import { Loader2, MessageCircle, Send, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { clientHelpChatFn } from "@/functions/client-help";
import { looksLikeSecret, SECRET_WARNING } from "@/lib/secret-check";

type Msg = { role: "client" | "ai"; text: string };

/** Opens the helper from anywhere on the portal, optionally sending a question. */
export function askClientHelp(prompt?: string) {
  window.dispatchEvent(new CustomEvent("dabr-client-help", { detail: { prompt } }));
}

const SUGGESTIONS = [
  "What is this step asking for, in simple terms?",
  "Why do you need this?",
  "Where do I find this information?",
];

const storageKey = (projectId: string) => `dabr-portal-help-v1:${projectId}`;

/**
 * Floating "Ask AI" for clients: explains the step they're on. Each step has its
 * own conversation, kept in this browser only.
 */
export function ClientHelp({
  projectId,
  requirementId,
  stepTitle,
}: {
  projectId: string;
  requirementId: string;
  stepTitle: string;
}) {
  const [open, setOpen] = useState(false);
  const [chats, setChats] = useState<Record<string, Msg[]>>(() => {
    if (typeof window === "undefined") return {};
    try {
      const saved = JSON.parse(
        window.localStorage.getItem(storageKey(projectId)) ?? "{}",
      ) as Record<string, Msg[]>;
      // Scrub anything secret-looking that an older version may have kept.
      return Object.fromEntries(
        Object.entries(saved).map(([k, v]) => [
          k,
          v.map((m) =>
            m.role === "client" && looksLikeSecret(m.text)
              ? { ...m, text: "[Message removed: it looked like it had a password or code]" }
              : m,
          ),
        ]),
      );
    } catch {
      return {};
    }
  });
  const msgs = chats[requirementId] ?? [];
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sendRef = useRef<(t: string) => void>(() => {});

  useEffect(() => {
    try {
      // Keep the last 20 messages of each step.
      const trimmed = Object.fromEntries(Object.entries(chats).map(([k, v]) => [k, v.slice(-20)]));
      window.localStorage.setItem(storageKey(projectId), JSON.stringify(trimmed));
    } catch {
      // Storage full: the chat just isn't kept.
    }
  }, [chats, projectId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [msgs.length, busy, open]);

  useEffect(() => {
    const onAsk = (e: Event) => {
      const d = (e as CustomEvent<{ prompt?: string }>).detail ?? {};
      setOpen(true);
      if (d.prompt) sendRef.current(d.prompt);
    };
    window.addEventListener("dabr-client-help", onAsk);
    return () => window.removeEventListener("dabr-client-help", onAsk);
  }, []);

  const push = (id: string, m: Msg) =>
    setChats((prev) => ({ ...prev, [id]: [...(prev[id] ?? []), m] }));

  async function send(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    // The step can change while waiting: the answer goes to the step it was about.
    const id = requirementId;
    const history = msgs;
    setInput("");
    if (looksLikeSecret(message)) {
      // Not sent to the AI and not saved: only a placeholder is kept.
      push(id, {
        role: "client",
        text: "[Message removed: it looked like it had a password or code]",
      });
      push(id, { role: "ai", text: SECRET_WARNING });
      return;
    }
    push(id, { role: "client", text: message });
    setBusy(true);
    try {
      const res = await clientHelpChatFn({
        data: { projectId, requirementId: id, message, history },
      });
      push(id, { role: "ai", text: res.reply });
    } catch {
      push(id, {
        role: "ai",
        text: "Sorry, I can't answer right now. Please try again in a moment, or use “I can't do this yet” under the step to ask the DABR team.",
      });
    } finally {
      setBusy(false);
    }
  }
  sendRef.current = send;

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-6 right-6 z-40 flex items-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground shadow-raised transition-transform hover:-translate-y-0.5 hover:bg-primary-hover"
          aria-label="Ask AI about this step"
        >
          <MessageCircle className="h-4 w-4" /> Ask AI
        </button>
      )}
      {open && (
        <div className="fixed bottom-6 right-6 z-40 flex h-[min(560px,calc(100vh-3rem))] w-[min(400px,calc(100vw-3rem))] flex-col overflow-hidden rounded-2xl border bg-card shadow-raised animate-fade-up">
          <div className="flex items-start gap-3 border-b bg-brand-soft px-4 py-3">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold">Help with this step</div>
              <div className="truncate text-[11px] text-muted-foreground">{stepTitle}</div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-md p-1 text-muted-foreground hover:bg-card hover:text-foreground"
              aria-label="Close help"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4 text-sm">
            {msgs.length === 0 && (
              <div className="space-y-2">
                <p className="text-muted-foreground">
                  Not sure what this step means or why we need it? Ask me anything about it. I can
                  explain, but I can&apos;t fill it in for you.
                </p>
                {SUGGESTIONS.map((s) => (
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
              <div key={i} className={cn("flex", m.role === "client" && "justify-end")}>
                <div
                  className={cn(
                    "max-w-[90%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5",
                    m.role === "client"
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-foreground",
                  )}
                >
                  {m.text}
                </div>
              </div>
            ))}
            {busy && (
              <div className="inline-flex items-center gap-2 rounded-2xl bg-muted px-3.5 py-2.5 text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Thinking…
              </div>
            )}
          </div>

          <div className="border-t p-3">
            <div className="flex items-end gap-2">
              <Textarea
                rows={2}
                maxLength={1500}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send(input);
                  }
                }}
                placeholder="Ask about this step…"
                className="min-h-0 resize-none"
              />
              <Button
                size="icon"
                onClick={() => send(input)}
                disabled={busy || !input.trim()}
                aria-label="Send"
              >
                <Send />
              </Button>
            </div>
            <p className="mt-1.5 text-[10px] text-muted-foreground">
              AI can make mistakes. Never type passwords here; we never need them.
            </p>
          </div>
        </div>
      )}
    </>
  );
}
