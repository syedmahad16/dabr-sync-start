import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bot,
  Check,
  Pencil,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  FileText,
  Link2,
  Loader2,
  Plus,
  Send,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { InviteEmailWarning } from "@/components/app/invite-email-warning";
import { TierDeliverables, TierPicker } from "@/components/app/tier-start";
import type { Tier } from "@/lib/tiers";
import { AppShell, PageHeader } from "@/components/app/app-shell";
import { Chip, Panel } from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { chunkText, type TextChunk } from "@/lib/chunker";
import { extractTextFromPdf } from "@/lib/pdf-extract";
import {
  foldListContradictions,
  mergeExtractedFacts,
  normalizeFactKey,
  normalizeForComparison,
  type Contradiction,
  type ExtractedFact,
} from "@/lib/canonical";
import {
  RULEBOOK_SWITCHES,
  FACT_CATALOG,
  isPlaceholderValue,
  isNo,
  isUnknownValue,
  isYes,
} from "@/lib/fact-catalog";
import { AdminGuide, GUIDE_KEY, askGuide } from "@/components/app/admin-guide";
import { scanSwitchesFn, type GuideChange, type SwitchScanItem } from "@/functions/guide";
import {
  GATE_LABELS,
  GATE_ORDER,
  MODULE_LABELS,
  MODULES,
  SELLABLE_MODULES,
  type GateKey,
} from "@/lib/domain";
import { resolveActiveModules } from "@/lib/rulebook-engine";
import { coveringPreset, dedupeQuestions, type CoveredRequirement } from "@/lib/question-dedupe";
import { getRequirementContent } from "@/lib/requirement-content";
import { copyPortalLink } from "@/lib/portal-link";
import {
  adminQuestionChatFn,
  extractChunkFn,
  type QuestionProposal,
  type ChunkExtractionResult,
  type ProposedQuestion,
  type ProposedQuestionField,
} from "@/functions/extract";
import { createProjectAndGenerateRequirementsFn } from "@/functions/projects";
import { planQuestionsFn, type PlanQuestionsResult } from "@/functions/question-planner";
import { staffPage } from "@/lib/page-access";

export const Route = createFileRoute("/admin")({
  beforeLoad: staffPage,
  component: NewOnboardingPage,
});

type SourceLabel = "sow" | "preexisting_qa" | "transcript";
/** aiValue: what the AI first proposed, kept when the admin edits the value. */
type Fact = ExtractedFact & { confirmed: boolean; aiValue?: string };

/** Stable id for a conflict, so the guide can name one even after others are resolved. */
function conflictId(c: Contradiction): string {
  return `${c.fact_key}~${normalizeForComparison(c.value_b).slice(0, 48)}`;
}

const DRAFT_KEY = "dabr-admin-draft-v1";
/** The question-assistant conversation, kept with the draft. */
const CHAT_KEY = "dabr-admin-chat-v1";

/**
 * Phone numbers that appear both as the AI line and as the human fallback.
 * Catches "the AI answers the main line and transfers to the front desk, which
 * is the main line" before the client is ever asked.
 */
function sameNumberOverlap(facts: Fact[]): string[] {
  const nums = (v: string | undefined) =>
    (v ?? "")
      .match(/(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/g)
      ?.map((n) => n.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "")) ?? [];
  const ai = new Set(nums(facts.find((f) => f.key === "voice.ai_phone_number")?.value));
  const fb = nums(facts.find((f) => f.key === "voice.fallback_number")?.value);
  return Array.from(new Set(fb.filter((n) => ai.has(n)))).map(
    (n) => `(${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6)}`,
  );
}

const STEPS = ["Sources", "Review facts", "Client questions", "Generate"] as const;

const SOURCE_META: Record<SourceLabel, { title: string; hint: string; optional?: boolean }> = {
  sow: { title: "Scope of Work", hint: "The signed SoW. PDF, TXT or paste." },
  preexisting_qa: {
    title: "Pre-existing Q&A",
    hint: "Any answers or intake notes the client already gave.",
  },
  transcript: {
    title: "Call transcript",
    hint: "Fathom transcript, if the deal closed on a call.",
    optional: true,
  },
};

/**
 * The AI often reuses ids like "q1" across document parts. Duplicate ids broke
 * delete/expand (React kept stale rows), so every question gets its own id here.
 */
let questionSeq = 0;
function newQuestionId() {
  questionSeq += 1;
  return `q_${Date.now().toString(36)}_${questionSeq}`;
}
function withUniqueId(q: ProposedQuestion): ProposedQuestion {
  return { ...q, id: newQuestionId() };
}

const FACT_LABELS = new Map(FACT_CATALOG.map((f) => [f.key, f.label]));

/** What each sellable module means, shown when hovering its toggle. */
const MODULE_HINTS: Record<string, string> = {
  voice_ai: "An AI that answers (or makes) phone calls",
  ai_chat:
    "An AI that replies to texts, website chat or Facebook/Instagram DMs (GHL Conversation AI)",
  ghl_buildout: "CRM, pipelines, forms, workflows, sequences, imports",
  website: "DABR builds or rebuilds the website",
  booking: "Booking integration (Vagaro, Mindbody, Boulevard...)",
};

interface Diagnostic {
  chunks: Array<TextChunk & { sourceLabel: SourceLabel }>;
  results: ChunkExtractionResult[];
  rawFactCount: number;
  failed: number;
}

function NewOnboardingPage() {
  const [step, setStep] = useState(0);
  const [projectName, setProjectName] = useState("");
  const [sources, setSources] = useState<Record<SourceLabel, string>>({
    sow: "",
    preexisting_qa: "",
    transcript: "",
  });

  const [extracting, setExtracting] = useState<{
    done: number;
    total: number;
    label: string;
  } | null>(null);
  const [modules, setModules] = useState<string[]>([]);
  const [facts, setFacts] = useState<Fact[]>([]);
  const [contradictions, setContradictions] = useState<Contradiction[]>([]);
  /** What the whole-document read said about each rulebook switch. */
  const [switchScan, setSwitchScan] = useState<Record<string, SwitchScanItem>>({});
  const [scanning, setScanning] = useState(false);
  const [questions, setQuestions] = useState<ProposedQuestion[]>([]);
  /** Draft questions from the first read, fed to the planner. */
  const [candidates, setCandidates] = useState<ProposedQuestion[]>([]);
  const [plan, setPlan] = useState<PlanQuestionsResult | null>(null);
  const questionsRef = useRef(questions);
  questionsRef.current = questions;
  /** First-draft questions the plan left out, with why. You can restore them. */
  const [setAside, setSetAside] = useState<PlanQuestionsResult["setAside"]>([]);
  const [planning, setPlanning] = useState(false);
  const [planKey, setPlanKey] = useState<string | null>(null);
  const [researchOnline, setResearchOnline] = useState(true);
  const [diagnostic, setDiagnostic] = useState<Diagnostic | null>(null);

  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<{
    projectId: string;
    requirementsCount: number;
    customQuestionsSaved: number;
    warnings: string[];
    skipped?: Array<{ template_key: string; title: string; reason: string }>;
  } | null>(null);

  /** Set when this onboarding started from a tier instead of a document. */
  const [tier, setTier] = useState<Tier | null>(null);
  const [tierDeliverables, setTierDeliverables] = useState<string[]>([]);

  const hasInput = Boolean(sources.sow.trim() || sources.preexisting_qa.trim());
  const extracted = diagnostic !== null;
  const ready = extracted || tier !== null;

  // Keep unsaved work in this browser, so a reload (or a dev-server restart)
  // doesn't throw away the extraction and every edit.
  const [restoredAt, setRestoredAt] = useState<string | null>(null);
  const restoring = useRef(true);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(DRAFT_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        if (d && d.sources) {
          setStep(d.step ?? 0);
          setProjectName(d.projectName ?? "");
          setSources(d.sources);
          setModules(d.modules ?? []);
          // Older drafts flagged pieces of one list (e.g. deliverables) as conflicts.
          const folded = foldListContradictions<Fact>(d.facts ?? [], d.contradictions ?? []);
          setFacts(folded.facts);
          setContradictions(folded.contradictions);
          setSwitchScan(d.switchScan ?? {});
          setQuestions(d.questions ?? []);
          setCandidates(d.candidates ?? []);
          setPlan(d.plan ?? null);
          setSetAside(d.setAside ?? []);
          setPlanKey(d.planKey ?? null);
          setResearchOnline(d.researchOnline ?? true);
          setDiagnostic(d.diagnostic ?? null);
          setTier(d.tier ?? null);
          setTierDeliverables(d.tierDeliverables ?? []);
          setRestoredAt(d.savedAt ?? null);
        }
      }
    } catch {
      // A broken draft is ignored.
    }
    restoring.current = false;
  }, []);
  useEffect(() => {
    if (restoring.current || created) return;
    const empty =
      !sources.sow && !sources.preexisting_qa && !sources.transcript && !projectName && !tier;
    if (empty) return;
    const t = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          DRAFT_KEY,
          JSON.stringify({
            savedAt: new Date().toISOString(),
            step,
            projectName,
            sources,
            modules,
            facts,
            contradictions,
            switchScan,
            questions,
            candidates,
            plan,
            setAside,
            planKey,
            researchOnline,
            tier,
            tierDeliverables,
            // Raw AI responses can be large; the summary is enough to continue.
            diagnostic: diagnostic && {
              ...diagnostic,
              results: diagnostic.results.map((r) => ({
                ...r,
                rawResponse: r.rawResponse.slice(0, 2000),
              })),
            },
          }),
        );
      } catch {
        // Storage full or blocked: carry on without a draft.
      }
    }, 600);
    return () => window.clearTimeout(t);
  }, [
    step,
    projectName,
    sources,
    modules,
    facts,
    contradictions,
    switchScan,
    questions,
    candidates,
    plan,
    setAside,
    planKey,
    researchOnline,
    tier,
    tierDeliverables,
    diagnostic,
    created,
  ]);
  function discardDraft() {
    window.localStorage.removeItem(DRAFT_KEY);
    window.localStorage.removeItem(CHAT_KEY);
    window.localStorage.removeItem(GUIDE_KEY);
    window.location.reload();
  }

  // Warn before closing the tab with unsaved work (extraction + edits live only in this page).
  useEffect(() => {
    if (!ready || created) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [ready, created]);

  /**
   * Reads every document at once to fill the rulebook switches. Suggestions
   * stay unconfirmed, and a value you set yourself is never overwritten.
   */
  async function runSwitchScan(): Promise<void> {
    setScanning(true);
    try {
      const { items } = await scanSwitchesFn({ data: { sources } });
      setSwitchScan(Object.fromEntries(items.map((it) => [it.key, it])));
      setFacts((prev) => {
        let next = [...prev];
        for (const it of items) {
          if (it.value === null) continue;
          const idx = next.findIndex((f) => f.key === it.key);
          const mine = idx !== -1 && next[idx].confirmed && next[idx].source === "team";
          if (mine) continue;
          const fact: Fact = {
            key: it.key,
            value: it.value,
            source: it.source ?? "sow",
            ...(it.quote ? { quote: it.quote } : {}),
            confidence: it.status === "found" ? "high" : "medium",
            confirmed: idx !== -1 && next[idx].confirmed && next[idx].value === it.value,
            aiValue: it.value,
          };
          next = idx === -1 ? [...next, fact] : next.map((f, j) => (j === idx ? fact : f));
        }
        return next;
      });
      toast.success(
        `Read the documents for the rulebook switches: ${items.filter((i) => i.value !== null).length} of ${items.length} answered. Check and confirm them.`,
      );
    } catch (err) {
      toast.error(
        `Couldn't fill the rulebook switches: ${err instanceof Error ? err.message : "AI error"}`,
      );
    } finally {
      setScanning(false);
    }
  }

  async function runExtraction() {
    if (!hasInput) {
      toast.error("Add a Scope of Work or pre-existing Q&A first.");
      return;
    }
    setTier(null);
    setTierDeliverables([]);
    const chunks: Diagnostic["chunks"] = [];
    (Object.keys(sources) as SourceLabel[]).forEach((label) => {
      if (!sources[label].trim()) return;
      for (const c of chunkText(sources[label], { maxChars: 3500, overlapChars: 300 })) {
        chunks.push({ ...c, sourceLabel: label });
      }
    });

    setExtracting({
      done: 0,
      total: chunks.length,
      label: SOURCE_META[chunks[0].sourceLabel].title,
    });
    const results: ChunkExtractionResult[] = [];
    const rawFacts: ExtractedFact[] = [];
    const qs: ProposedQuestion[] = [];
    const mods = new Set<string>();
    let failed = 0;

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      setExtracting({ done: i, total: chunks.length, label: SOURCE_META[chunk.sourceLabel].title });
      try {
        const res = await extractChunkFn({
          data: { chunkIndex: i, text: chunk.text, sourceLabel: chunk.sourceLabel },
        });
        results.push(res);
        res.modules_detected.forEach((m) => mods.add(m));
        rawFacts.push(...res.facts);
        qs.push(
          ...res.proposed_questions.map((q) => ({
            ...withUniqueId(q),
            origin: "document" as const,
          })),
        );
      } catch (err) {
        failed++;
        results.push({
          chunkIndex: i,
          modules_detected: [],
          facts: [],
          proposed_questions: [],
          contradictions: [],
          rawResponse: `ERROR: ${err instanceof Error ? err.message : "Chunk failed"}`,
          retries: 1,
        });
      }
      // Pace sequential calls to stay under Groq rate limits.
      if (i < chunks.length - 1) await new Promise((r) => setTimeout(r, 1200));
    }

    const merged = mergeExtractedFacts(rawFacts);
    // Nothing is confirmed automatically: you confirm every fact.
    setFacts(merged.facts.map((f) => ({ ...f, confirmed: false })));
    setContradictions(merged.contradictions);
    setModules(Array.from(mods).filter((m) => (MODULES as readonly string[]).includes(m)));
    // De-duplicate questions by title across chunks
    const seen = new Set<string>();
    const firstRead = qs.filter((q) => {
      const k = q.title.trim().toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    setCandidates(firstRead);
    setQuestions(firstRead);
    setPlan(null);
    setPlanKey(null);
    setDiagnostic({ chunks, results, rawFactCount: rawFacts.length, failed });
    if (failed < chunks.length) {
      setExtracting({
        done: chunks.length,
        total: chunks.length,
        label: "the whole scope for the rulebook switches",
      });
      await runSwitchScan();
    }
    setExtracting(null);

    if (!projectName.trim()) {
      const name = merged.facts.find((f) => f.key === "core.business_name")?.value;
      if (name) setProjectName(name);
    }

    if (failed === chunks.length) {
      toast.error("Extraction failed for every part of the documents. Check your AI keys.");
      return;
    }
    if (failed > 0)
      toast.warning(`${failed} of ${chunks.length} parts failed. Review the extraction details.`);
    else
      toast.success(
        `Found ${merged.facts.length} fact${merged.facts.length === 1 ? "" : "s"} and ${seen.size} question${seen.size === 1 ? "" : "s"}`,
      );
    setStep(1);
  }

  /** What the plan depends on: re-plan when modules or confirmed facts change. */
  const currentPlanKey = useMemo(
    () =>
      JSON.stringify([
        [...modules].sort(),
        facts
          .filter((f) => f.confirmed)
          .map((f) => `${f.key}=${f.value}`)
          .sort(),
        researchOnline,
      ]),
    [modules, facts, researchOnline],
  );

  async function runPlan() {
    if (planning) return;
    setPlanning(true);
    // Drafts you deleted stay deleted: only drafts still listed (or set aside) go to the plan.
    const startIds = new Set(questions.map((q) => q.id));
    const asideIds = new Set(setAside.map((a) => a.question.id));
    const liveDrafts = candidates.filter((c) => startIds.has(c.id) || asideIds.has(c.id));
    try {
      const res = await planQuestionsFn({
        data: {
          sources,
          modules,
          facts: facts.map((f) => ({
            key: f.key,
            value: f.value,
            confirmed: f.confirmed,
            confidence: f.confidence,
          })),
          candidates: liveDrafts,
          research: researchOnline,
        },
      });
      setPlan(res);
      setPlanKey(currentPlanKey);
      // The plan replaces the AI's questions. Anything you added, edited or got
      // from the assistant stays; drafts the plan left out go to "Set aside".
      const isMine = (q: ProposedQuestion) =>
        q.origin === "manual" || q.origin === "assistant" || Boolean(q.edited);
      // The latest list: you may have edited drafts while the plan was running.
      const kept = questionsRef.current.filter(isMine);
      const keptIds = new Set(kept.map((q) => q.id));
      const keptTitles = new Set(kept.map((q) => q.title.trim().toLowerCase()));
      // Drafts deleted while the plan was running don't come back either.
      const latestIds = new Set(questionsRef.current.map((q) => q.id));
      const deletedIds = new Set([...startIds].filter((id) => !latestIds.has(id)));
      const allBlocked = [...res.covered, ...(res.skipped ?? [])];
      const isAutoSelected = (q: ProposedQuestion) => {
        if (q.origin === "manual" || q.origin === "assistant" || q.edited) return true;
        if (q.priority === "must") return true;
        return false;
      };
      const rawFromPlan = res.questions
        .filter((q) => !keptIds.has(q.id) && !deletedIds.has(q.id))
        .map((q) => {
          const item = q.origin === "document" ? q : withUniqueId(q);
          return { ...item, included: isAutoSelected(item) };
        });
      const fromPlan = dedupeQuestions(rawFromPlan.filter((q) => !coveringPreset(q, allBlocked)));
      const added = fromPlan.filter((q) => q.origin === "plan").length;
      setQuestions((prev) => dedupeQuestions([...fromPlan, ...prev.filter(isMine)]));
      // A draft you edited is still in the list (same id, maybe a new title).
      const aside = res.setAside.filter(
        (a) =>
          !keptIds.has(a.question.id) &&
          !deletedIds.has(a.question.id) &&
          !keptTitles.has(a.question.title.trim().toLowerCase()),
      );
      setSetAside(aside);
      res.warnings.forEach((w) => toast.warning(w, { duration: 8000 }));
      toast.success(
        `Plan ready: ${added} question${added === 1 ? "" : "s"} added to your drafts.${
          aside.length
            ? ` ${aside.length} draft${aside.length === 1 ? " was a repeat" : "s were repeats"} of the checklist or the plan: see “Set aside”.`
            : ""
        }`,
        { duration: 8000 },
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't plan the questions");
    } finally {
      setPlanning(false);
    }
  }

  function goToQuestions() {
    setStep(2);
    // Without a document there is nothing for the AI to plan from.
    if (hasInput && planKey !== currentPlanKey) void runPlan();
  }

  /** Fills the review step from a tier. Anything from an earlier start is replaced. */
  function startFromTier(t: Tier) {
    setTier(t);
    setTierDeliverables(t.deliverables);
    setModules(t.modules);
    setFacts(
      Object.entries(t.switches).map(([key, value]) => ({
        key,
        value,
        source: "team",
        confidence: "high",
        confirmed: true,
      })),
    );
    setContradictions([]);
    setSwitchScan({});
    setQuestions([]);
    setCandidates([]);
    setPlan(null);
    setSetAside([]);
    setPlanKey(null);
    setDiagnostic(null);
    setSources({ sow: "", preexisting_qa: "", transcript: "" });
    setStep(1);
  }

  async function generate() {
    if (!projectName.trim()) {
      toast.error("Give the project a name first.");
      setStep(0);
      return;
    }
    setCreating(true);
    try {
      const res = await createProjectAndGenerateRequirementsFn({
        data: {
          projectName: projectName.trim(),
          modulesDetected: modules,
          facts: facts.map((f) => ({ ...f, key: f.key, quote: f.quote })),
          questions: questions.filter((q) => q.included !== false),
          deliverables: tier
            ? tierDeliverables.map((name) => ({ name, module: "core" }))
            : (plan?.deliverables ?? []),
          tierId: tier?.id,
        },
      });
      setCreated(res);
      window.localStorage.removeItem(DRAFT_KEY);
      window.localStorage.removeItem(CHAT_KEY);
      window.localStorage.removeItem(GUIDE_KEY);
      res.warnings.forEach((w) => toast.warning(w, { duration: 10000 }));
      toast.success(`Created ${res.requirementsCount} requirements`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't create the project");
    } finally {
      setCreating(false);
    }
  }

  /** Changes the guide proposed and you approved. They count as your own (confirmed). */
  function applyGuideChanges(changes: GuideChange[]): string[] {
    const notes: string[] = [];
    const setValue = (key: string, value: string) =>
      setFacts((prev) => {
        if (value === "") return prev.filter((f) => f.key !== key);
        const idx = prev.findIndex((f) => f.key === key);
        if (idx === -1)
          return [...prev, { key, value, source: "team", confidence: "high", confirmed: true }];
        return prev.map((f, i) =>
          i === idx
            ? { ...f, aiValue: f.aiValue ?? f.value, value, source: "team", confirmed: true }
            : f,
        );
      });
    const openIds = new Set(contradictions.map(conflictId));
    for (const c of changes) {
      if (c.type === "set_fact") setValue(c.key, c.value);
      else if (c.type === "set_module")
        setModules((prev) =>
          c.on ? Array.from(new Set([...prev, c.module])) : prev.filter((m) => m !== c.module),
        );
      else if (c.type === "resolve_conflict") {
        if (!openIds.has(c.id)) {
          notes.push(`The ${FACT_LABELS.get(c.key) ?? c.key} conflict was already resolved.`);
          continue;
        }
        setValue(c.key, c.value);
        setContradictions((prev) => prev.filter((x) => conflictId(x) !== c.id));
      }
    }
    return notes;
  }

  const confirmedCount = facts.filter((f) => f.confirmed).length;
  const canGoTo = (i: number) => i === 0 || ready;

  return (
    <AppShell>
      <PageHeader
        eyebrow="New onboarding"
        title={projectName.trim() || "New client"}
        description="AI proposes, you confirm, and the rulebook decides what the client has to provide."
      />

      {restoredAt && !created && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/30 bg-brand-soft px-4 py-2.5 text-sm">
          <span>
            Picked up your unsaved onboarding from {new Date(restoredAt).toLocaleString()}.
          </span>
          <Button size="sm" variant="ghost" onClick={discardDraft}>
            Discard and start over
          </Button>
        </div>
      )}

      {/* Stepper */}
      <ol className="mb-8 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {STEPS.map((label, i) => {
          const done = i < step || (i === 3 && created);
          const active = i === step;
          return (
            <li key={label}>
              <button
                type="button"
                disabled={!canGoTo(i) || Boolean(created)}
                onClick={() => setStep(i)}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left text-sm transition-colors disabled:cursor-not-allowed",
                  active
                    ? "border-primary bg-brand-soft"
                    : "bg-card hover:bg-muted disabled:hover:bg-card",
                )}
              >
                <span
                  className={cn(
                    "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                    done
                      ? "bg-success text-white"
                      : active
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground",
                  )}
                >
                  {done ? <Check className="h-3.5 w-3.5" /> : i + 1}
                </span>
                <span className={cn("truncate font-medium", !active && "text-muted-foreground")}>
                  {label}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      {step === 0 && !extracting && (
        <div className="mb-6">
          <TierPicker
            current={tier?.id ?? null}
            replacesWork={ready || hasInput}
            onPick={startFromTier}
          />
          <p className="mt-6 text-sm font-semibold">Or read a scope document</p>
        </div>
      )}
      {step === 0 && (
        <SourcesStep
          projectName={projectName}
          setProjectName={setProjectName}
          sources={sources}
          setSources={setSources}
          extracting={extracting}
          onExtract={runExtraction}
          extracted={extracted}
          canContinue={ready}
          onContinue={() => setStep(1)}
        />
      )}

      {step === 1 && tier && (
        <div className="mb-6">
          <TierDeliverables tier={tier} value={tierDeliverables} onChange={setTierDeliverables} />
        </div>
      )}
      {step === 1 && (
        <ReviewStep
          hasDocuments={hasInput}
          modules={modules}
          setModules={setModules}
          facts={facts}
          setFacts={setFacts}
          contradictions={contradictions}
          setContradictions={setContradictions}
          switchScan={switchScan}
          scanning={scanning}
          onScan={runSwitchScan}
          diagnostic={diagnostic}
          onBack={() => setStep(0)}
          onNext={goToQuestions}
        />
      )}

      {step === 2 && (
        <QuestionsStep
          questions={questions}
          setQuestions={setQuestions}
          sowText={[sources.sow, sources.preexisting_qa, sources.transcript]
            .filter(Boolean)
            .join("\n\n")}
          modules={modules}
          confirmedFacts={facts
            .filter((f) => f.confirmed)
            .map((f) => ({ key: f.key, value: f.value }))}
          plan={plan}
          setAside={setAside}
          setSetAside={setSetAside}
          planning={planning}
          planStale={hasInput && planKey !== currentPlanKey}
          researchOnline={researchOnline}
          setResearchOnline={setResearchOnline}
          onReplan={runPlan}
          onBack={() => setStep(1)}
          onNext={() => setStep(3)}
        />
      )}

      {step === 3 && (
        <GenerateStep
          plan={plan}
          planStale={planKey !== currentPlanKey}
          projectName={projectName}
          setProjectName={setProjectName}
          modules={modules}
          confirmedCount={confirmedCount}
          unconfirmedCount={facts.length - confirmedCount}
          questions={questions.filter((q) => q.included !== false).length}
          creating={creating}
          created={created}
          onBack={() => setStep(2)}
          onGenerate={generate}
        />
      )}

      {extracted && !created && step > 0 && (
        <AdminGuide
          step={STEPS[step]}
          getContext={() => ({
            sources,
            context: {
              step: STEPS[step],
              projectName,
              modules,
              facts: facts.map((f) => ({
                key: f.key,
                value: f.value,
                confirmed: f.confirmed,
                source: f.source,
                ...(f.quote ? { quote: f.quote } : {}),
              })),
              switchNotes: Object.fromEntries(
                Object.values(switchScan).map((it) => [
                  it.key,
                  {
                    status: it.status,
                    reason: it.reason,
                    ...(it.quote ? { quote: it.quote } : {}),
                  },
                ]),
              ),
              conflicts: contradictions.map((c) => ({
                id: conflictId(c),
                key: c.fact_key,
                value_a: c.value_a,
                source_a: c.source_a,
                ...(c.quote_a ? { quote_a: c.quote_a } : {}),
                value_b: c.value_b,
                source_b: c.source_b,
                ...(c.quote_b ? { quote_b: c.quote_b } : {}),
              })),
            },
          })}
          onApply={applyGuideChanges}
        />
      )}
    </AppShell>
  );
}

/* ───────────────────────────── Step 1: Sources ───────────────────────────── */

function SourcesStep(props: {
  projectName: string;
  setProjectName: (v: string) => void;
  sources: Record<SourceLabel, string>;
  setSources: React.Dispatch<React.SetStateAction<Record<SourceLabel, string>>>;
  extracting: { done: number; total: number; label: string } | null;
  onExtract: () => void;
  extracted: boolean;
  canContinue: boolean;
  onContinue: () => void;
}) {
  const { sources, setSources, extracting } = props;
  return (
    <div className="space-y-6 animate-fade-up">
      <Panel>
        <div className="grid gap-1.5 sm:max-w-md">
          <Label htmlFor="pname">Client / project name</Label>
          <Input
            id="pname"
            value={props.projectName}
            onChange={(e) => props.setProjectName(e.target.value)}
            placeholder="e.g. Glow Wellness Med Spa"
            className="h-10"
          />
          <p className="text-xs text-muted-foreground">
            Leave blank and we&apos;ll use the business name the AI finds.
          </p>
        </div>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-3">
        {(Object.keys(SOURCE_META) as SourceLabel[]).map((label) => (
          <SourceCard
            key={label}
            label={label}
            value={sources[label]}
            onChange={(v) => setSources((s) => ({ ...s, [label]: v }))}
          />
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card p-4 shadow-card">
        {extracting ? (
          <div className="flex-1">
            <div className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2 font-medium">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                Reading {extracting.label}…
              </span>
              <span className="text-xs text-muted-foreground">
                Part {Math.min(extracting.done + 1, extracting.total)} of {extracting.total}
              </span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-all duration-500"
                style={{ width: `${(extracting.done / Math.max(extracting.total, 1)) * 100}%` }}
              />
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            The AI reads each document in parts, pulls out facts, and drafts questions for the
            client.
          </p>
        )}
        <div className="flex items-center gap-2">
          {props.canContinue && !extracting && (
            <Button variant="outline" onClick={props.onContinue}>
              Continue to review <ArrowRight />
            </Button>
          )}
          <Button
            onClick={props.onExtract}
            disabled={Boolean(extracting) || !(sources.sow.trim() || sources.preexisting_qa.trim())}
          >
            {extracting ? <Loader2 className="animate-spin" /> : <Sparkles />}
            {props.extracted ? "Run again" : "Run AI extraction"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function SourceCard({
  label,
  value,
  onChange,
}: {
  label: SourceLabel;
  value: string;
  onChange: (v: string) => void;
}) {
  const meta = SOURCE_META[label];
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function load(file: File | undefined) {
    if (!file) return;
    setLoading(true);
    try {
      const text =
        file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
          ? await extractTextFromPdf(file)
          : await file.text();
      if (!text.trim()) toast.warning(`${file.name} has no readable text (is it a scanned PDF?)`);
      onChange(text);
      toast.success(`Loaded ${file.name}`);
    } catch (err) {
      toast.error(
        `Couldn't read ${file.name}: ${err instanceof Error ? err.message : "unknown error"}`,
      );
    } finally {
      setLoading(false);
    }
  }

  const words = value.trim() ? value.trim().split(/\s+/).length : 0;

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        load(e.dataTransfer.files?.[0]);
      }}
      className={cn(
        "flex flex-col rounded-xl border bg-card shadow-card transition-colors",
        dragging && "border-primary bg-brand-soft",
      )}
    >
      <div className="flex items-start justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <FileText className="h-4 w-4 text-muted-foreground" />
            {meta.title}
            {meta.optional && <Chip>Optional</Chip>}
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">{meta.hint}</p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => inputRef.current?.click()}
          disabled={loading}
        >
          {loading ? <Loader2 className="animate-spin" /> : <Upload />} File
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,.txt,.md"
          className="hidden"
          onChange={(e) => {
            load(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      <Textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Paste text, or drop a PDF / TXT file here…"
        rows={10}
        className="min-h-48 flex-1 resize-y rounded-none border-0 font-mono text-xs shadow-none focus-visible:ring-0"
      />
      <div className="flex items-center justify-between border-t px-4 py-2 text-[11px] text-muted-foreground">
        <span>{words ? `${words.toLocaleString()} words` : "Empty"}</span>
        {value && (
          <button type="button" className="hover:text-foreground" onClick={() => onChange("")}>
            Clear
          </button>
        )}
      </div>
    </div>
  );
}

/* ───────────────────────────── Step 2: Review ───────────────────────────── */

function ReviewStep(props: {
  hasDocuments: boolean;
  modules: string[];
  setModules: React.Dispatch<React.SetStateAction<string[]>>;
  facts: Fact[];
  setFacts: React.Dispatch<React.SetStateAction<Fact[]>>;
  contradictions: Contradiction[];
  setContradictions: React.Dispatch<React.SetStateAction<Contradiction[]>>;
  switchScan: Record<string, SwitchScanItem>;
  scanning: boolean;
  onScan: () => void;
  diagnostic: Diagnostic | null;
  onBack: () => void;
  onNext: () => void;
}) {
  const { modules, setModules, facts, setFacts } = props;
  const [filter, setFilter] = useState<"all" | "unconfirmed">("all");
  const [showDiag, setShowDiag] = useState(false);
  const [newKey, setNewKey] = useState("");

  const implied = useMemo(() => {
    const active = resolveActiveModules(modules);
    return Array.from(active).filter((m) => m !== "core" && !modules.includes(m));
  }, [modules]);

  const switchKeys = new Set(RULEBOOK_SWITCHES.map((s) => s.key));
  const listed = facts
    .map((f, i) => ({ f, i }))
    .filter(({ f }) => !switchKeys.has(f.key))
    .filter(({ f }) => filter === "all" || !f.confirmed);
  const regular = facts.filter((f) => !switchKeys.has(f.key));
  const confirmed = regular.filter((f) => f.confirmed).length;

  function setFact(key: string, value: string) {
    setFacts((prev) => {
      const idx = prev.findIndex((f) => f.key === key);
      if (idx === -1) {
        return [...prev, { key, value, source: "team", confidence: "high", confirmed: true }];
      }
      return prev.map((f, i) =>
        i === idx ? { ...f, aiValue: f.aiValue ?? f.value, value, confirmed: true } : f,
      );
    });
  }
  const loopNumbers = sameNumberOverlap(facts);
  // "Fallback: the main line" while the AI answers the main line is the same loop,
  // described in words instead of numbers.
  const fallbackText = facts.find((f) => f.key === "voice.fallback_number")?.value ?? "";
  const wordyLoop =
    loopNumbers.length === 0 &&
    !/\d{3}.*\d{4}/.test(fallbackText) &&
    /\b(main (line|number)|front desk|same (line|number)|office line|reception)\b/i.test(
      fallbackText,
    );
  const otherEntities = facts.find(
    (f) => f.key === "a2p.other_entities" && !isPlaceholderValue(f.value),
  );
  const junk = facts.filter((f) => isPlaceholderValue(f.value));
  // Clinics, med spas, dental, therapy...: GHL is not HIPAA-compliant out of the box.
  const healthcare = facts.some(
    (f) =>
      ["core.business_type", "core.business_name"].includes(f.key) &&
      /\b(med ?spa|medical|clinic|dental|dentist|doctor|physician|health|therapy|therapist|chiropract|aesthetic|dermatolog|pharma|nurse|patient|hospital|surgery|wellness)\b/i.test(
        f.value,
      ),
  );

  function patch(i: number, p: Partial<Fact>) {
    setFacts((prev) => prev.map((f, j) => (j === i ? { ...f, ...p } : f)));
  }

  return (
    <div className="space-y-6 animate-fade-up">
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="What was sold"
          description="Toggle the modules in scope. The AI's guesses are pre-selected."
        >
          <div className="flex flex-wrap gap-2">
            {SELLABLE_MODULES.map((m) => {
              const on = modules.includes(m);
              return (
                <button
                  key={m}
                  type="button"
                  title={MODULE_HINTS[m]}
                  onClick={() =>
                    setModules((prev) => (on ? prev.filter((x) => x !== m) : [...prev, m]))
                  }
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors",
                    on
                      ? "border-primary bg-brand-soft text-primary"
                      : "bg-card text-muted-foreground hover:bg-muted",
                  )}
                >
                  {on ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                  {MODULE_LABELS[m]}
                </button>
              );
            })}
          </div>
          {implied.length > 0 && (
            <p className="mt-3 text-xs text-muted-foreground">
              Added automatically by the rulebook:{" "}
              {implied.map((m) => (
                <Chip key={m} className="mr-1">
                  {MODULE_LABELS[m] ?? m}
                </Chip>
              ))}
            </p>
          )}
          {modules.includes("voice_ai") && !modules.includes("ai_chat") && (
            <p className="mt-3 text-xs text-muted-foreground">
              Voice AI is for an AI that answers phone calls. If the scope only has a chatbot or
              &ldquo;AI text assistant&rdquo;, pick AI text assistant instead, or the client is
              asked about phone lines and call transfers.
            </p>
          )}
          {modules.length === 0 && (
            <p className="mt-3 flex items-center gap-1.5 text-xs text-warning">
              <AlertTriangle className="h-3.5 w-3.5" /> No modules selected. Only core requirements
              will be created.
            </p>
          )}
        </Panel>

        <Panel
          title="Rulebook switches"
          description="These switch requirements on or off. The AI fills them from all the documents; check each one and confirm it."
          actions={
            props.hasDocuments && (
              <Button size="sm" variant="outline" onClick={props.onScan} disabled={props.scanning}>
                {props.scanning ? <Loader2 className="animate-spin" /> : <Sparkles />}
                {props.scanning ? "Reading…" : "Fill from documents"}
              </Button>
            )
          }
        >
          <div className="divide-y">
            {RULEBOOK_SWITCHES.map((s) => {
              const fact = facts.find((f) => f.key === s.key);
              const value = fact?.value ?? "";
              const scan = props.switchScan[s.key];
              const suggested = Boolean(fact && !fact.confirmed);
              return (
                <div
                  key={s.key}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-sm">
                      {s.label}
                      <button
                        type="button"
                        onClick={() =>
                          askGuide(
                            `What should “${s.label}” be for this client? What do the documents say, and what would each choice change?`,
                            true,
                          )
                        }
                        className="rounded-full px-1.5 text-[11px] font-medium text-primary hover:bg-brand-soft"
                        title="Ask the AI guide about this switch"
                      >
                        Ask AI
                      </button>
                    </div>
                    {s.effect && (
                      <div className="text-[11px] leading-snug text-muted-foreground">
                        {s.effect}
                      </div>
                    )}
                    {scan && (
                      <div
                        className={cn(
                          "mt-1 rounded-md px-2 py-1 text-[11px] leading-snug",
                          scan.status === "unclear"
                            ? "bg-warning-soft text-warning"
                            : scan.status === "not_mentioned"
                              ? "bg-muted text-muted-foreground"
                              : "bg-brand-soft text-brand-deep",
                        )}
                      >
                        <span className="font-medium">
                          {scan.status === "found"
                            ? "Documents say: "
                            : scan.status === "inferred"
                              ? "AI concluded: "
                              : scan.status === "unclear"
                                ? "Unclear: "
                                : "Not mentioned: "}
                        </span>
                        {scan.reason}
                        {scan.quote && (
                          <span className="mt-0.5 block italic opacity-80">
                            “{scan.quote}”
                            {scan.source
                              ? ` (${SOURCE_META[scan.source as SourceLabel]?.title ?? scan.source})`
                              : ""}
                          </span>
                        )}
                      </div>
                    )}
                    {!scan && fact && fact.source !== "team" && (
                      <div
                        className="truncate text-[11px] text-muted-foreground"
                        title={fact.aiValue ?? fact.value}
                      >
                        AI found: “{fact.aiValue ?? fact.value}”
                      </div>
                    )}
                    {s.kind === "text" && isUnknownValue(value) && (
                      <div className="text-[11px] text-warning">
                        Unknown: its access/ID steps are added once the client names it.
                      </div>
                    )}
                    {suggested && (
                      <button
                        type="button"
                        onClick={() => setFact(s.key, fact!.value)}
                        className="mt-1 text-[11px] font-medium text-warning underline underline-offset-2"
                      >
                        AI suggestion, not confirmed. Click to confirm
                      </button>
                    )}
                  </div>
                  {s.kind === "yes_no" ? (
                    <div className="flex rounded-full border p-0.5">
                      {["yes", "no"].map((opt) => {
                        const match = opt === "yes" ? isYes(value) : isNo(value);
                        const on = Boolean(fact) && match;
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setFact(s.key, opt)}
                            className={cn(
                              "rounded-full px-3 py-1 text-xs font-medium capitalize",
                              on && fact?.confirmed
                                ? "bg-primary text-primary-foreground"
                                : on
                                  ? "bg-brand-soft text-primary outline-dashed outline-1 outline-primary/50"
                                  : "text-muted-foreground hover:bg-muted",
                            )}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <Input
                      value={value}
                      onChange={(e) => setFact(s.key, e.target.value)}
                      placeholder="None"
                      title={s.hint}
                      className={cn(
                        "h-8 w-48 text-xs",
                        suggested && "border-dashed border-primary/50 bg-brand-soft",
                      )}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </Panel>
      </div>

      {(loopNumbers.length > 0 || wordyLoop || junk.length > 0 || healthcare || otherEntities) && (
        <div className="space-y-2">
          {wordyLoop && (
            <div className="flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger-soft p-3.5 text-sm">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
              <div>
                <div className="font-medium text-danger">
                  Fallback is &ldquo;{fallbackText}&rdquo;: is that the line the AI answers?
                </div>
                <div className="mt-0.5 text-muted-foreground">
                  If the AI picks up the main line, transferring back to it loops the caller. Get a
                  separate number (a manager&apos;s mobile, or a line that doesn&apos;t forward).
                </div>
              </div>
            </div>
          )}
          {otherEntities && (
            <div className="flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning-soft p-3.5 text-sm">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <div>
                <div className="font-medium">More than one legal entity: {otherEntities.value}</div>
                <div className="mt-0.5 text-muted-foreground">
                  Each legal entity needs its own A2P brand (and EIN), or the locations must text
                  under one entity. Decide which before registering, and price the extra
                  registration.
                </div>
              </div>
            </div>
          )}
          {healthcare && (
            <div className="flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning-soft p-3.5 text-sm">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <div>
                <div className="font-medium">
                  Healthcare client: plan for patient privacy (HIPAA)
                </div>
                <div className="mt-0.5 text-muted-foreground">
                  GoHighLevel isn&apos;t HIPAA-compliant by default. Keep treatment and health
                  details out of SMS, AI call transcripts and custom fields, and tell the client in
                  writing what the AI must not collect.
                </div>
              </div>
            </div>
          )}
          {loopNumbers.length > 0 && (
            <div className="flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger-soft p-3.5 text-sm">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
              <div>
                <div className="font-medium text-danger">
                  Same number for the AI and the human fallback: {loopNumbers.join(", ")}
                </div>
                <div className="mt-0.5 text-muted-foreground">
                  Calls would loop. The client will be asked for a different fallback, but raise it
                  on your next call too (a manager&apos;s mobile, or a line that doesn&apos;t
                  forward).
                </div>
              </div>
            </div>
          )}
          {junk.length > 0 && (
            <div className="flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning-soft p-3.5 text-sm">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
              <div>
                {junk.length} fact{junk.length === 1 ? " has" : "s have"} a placeholder instead of a
                value ({junk.map((f) => FACT_LABELS.get(f.key) ?? f.key).join(", ")}). They
                won&apos;t be saved; fill them in or remove them.
              </div>
            </div>
          )}
        </div>
      )}

      {props.contradictions.length > 0 && (
        <Panel
          className="border-danger/30"
          title={
            <span className="flex items-center gap-2 text-danger">
              <AlertTriangle className="h-4 w-4" /> {props.contradictions.length} conflicting value
              {props.contradictions.length === 1 ? "" : "s"}
            </span>
          }
          description="Two places in the documents give different answers for the same thing. Pick the right one, or ask the AI to explain."
          actions={
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                askGuide(
                  "Explain each conflict in plain words: what each side says, where it comes from, and which you'd pick.",
                  true,
                )
              }
            >
              <Sparkles /> Explain all
            </Button>
          }
        >
          <div className="space-y-3">
            {props.contradictions.map((c, ci) => {
              const label = FACT_LABELS.get(c.fact_key) ?? c.fact_key;
              const sameDoc = c.source_a === c.source_b;
              const docName = (src: string) =>
                SOURCE_META[src as SourceLabel]?.title ?? (src === "team" ? "You" : src);
              return (
                <div key={ci} className="rounded-xl border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-medium">{label}</div>
                      <div className="text-[11px] text-muted-foreground">
                        {sameDoc
                          ? `Two parts of the ${docName(c.source_a)} say different things.`
                          : `The ${docName(c.source_a)} and the ${docName(c.source_b)} disagree.`}
                      </div>
                    </div>
                    <div className="flex gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-primary"
                        onClick={() =>
                          askGuide(
                            `Help me with the “${label}” conflict. A says: “${c.value_a.slice(0, 300)}”. B says: “${c.value_b.slice(0, 300)}”. What does each part of the documents mean, and which is right?`,
                            true,
                          )
                        }
                      >
                        <Sparkles /> Ask AI
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-muted-foreground"
                        title="Keep the current value and hide this conflict"
                        onClick={() =>
                          props.setContradictions((prev) => prev.filter((_, j) => j !== ci))
                        }
                      >
                        Dismiss
                      </Button>
                    </div>
                  </div>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    {[
                      { v: c.value_a, s: c.source_a, q: c.quote_a, tag: "A" },
                      { v: c.value_b, s: c.source_b, q: c.quote_b, tag: "B" },
                    ].map((opt) => (
                      <button
                        key={opt.tag}
                        type="button"
                        onClick={() => {
                          setFact(c.fact_key, opt.v);
                          props.setContradictions((prev) => prev.filter((_, j) => j !== ci));
                        }}
                        className="rounded-xl border bg-card px-3 py-2 text-left text-sm transition-colors hover:border-primary hover:bg-brand-soft"
                      >
                        <div className="text-[11px] font-semibold text-primary">
                          Option {opt.tag}
                        </div>
                        <div className="font-medium">{opt.v}</div>
                        {opt.q && (
                          <div className="mt-1 text-[11px] italic text-muted-foreground">
                            “{opt.q}”
                          </div>
                        )}
                        <div className="mt-1 text-[11px] text-muted-foreground">
                          from the {docName(opt.s)} · click to use
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </Panel>
      )}

      <Panel
        title={`Facts · ${confirmed} of ${regular.length} confirmed`}
        description="Only confirmed facts are saved. Edit anything the AI got wrong."
        actions={
          <>
            <div className="flex rounded-lg border p-0.5 text-xs">
              {(["all", "unconfirmed"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilter(f)}
                  className={cn(
                    "rounded-md px-2.5 py-1 font-medium capitalize",
                    filter === f ? "bg-muted text-foreground" : "text-muted-foreground",
                  )}
                >
                  {f}
                </button>
              ))}
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                setFacts((prev) =>
                  prev.map((f) => (f.confidence === "high" ? { ...f, confirmed: true } : f)),
                )
              }
            >
              Confirm high-confidence
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setFacts((prev) => prev.map((f) => ({ ...f, confirmed: true })))}
            >
              Confirm all
            </Button>
          </>
        }
        bodyClassName="p-0"
      >
        {listed.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted-foreground">
            {facts.length === 0 ? "No facts were extracted." : "Everything here is confirmed."}
          </p>
        ) : (
          <div className="divide-y">
            {listed.map(({ f, i }) => (
              <div
                key={`${f.key}-${i}`}
                className={cn(
                  "grid gap-3 px-5 py-3 sm:grid-cols-[220px_1fr_auto] sm:items-center",
                  f.confirmed && "bg-success-soft/40",
                )}
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">
                    {FACT_LABELS.get(f.key) ?? f.key}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1">
                    <code className="font-mono text-[10px] text-muted-foreground">{f.key}</code>
                    <Chip
                      tone={
                        f.confidence === "high"
                          ? "success"
                          : f.confidence === "medium"
                            ? "warning"
                            : "danger"
                      }
                    >
                      {f.confidence}
                    </Chip>
                  </div>
                </div>
                <div className="min-w-0">
                  <Input
                    value={f.value}
                    onChange={(e) => patch(i, { value: e.target.value })}
                    className="h-9 text-sm"
                  />
                  {f.quote && (
                    <p
                      className="mt-1 truncate text-[11px] italic text-muted-foreground"
                      title={f.quote}
                    >
                      “{f.quote}” · {SOURCE_META[f.source as SourceLabel]?.title ?? f.source}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant={f.confirmed ? "default" : "outline"}
                    onClick={() => patch(i, { confirmed: !f.confirmed })}
                    className={cn(f.confirmed && "bg-success text-white hover:bg-success/90")}
                  >
                    <CheckCircle2 /> {f.confirmed ? "Confirmed" : "Confirm"}
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Remove fact"
                    onClick={() => setFacts((prev) => prev.filter((_, j) => j !== i))}
                  >
                    <Trash2 className="text-muted-foreground" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2 border-t px-5 py-3">
          <Input
            value={newKey}
            onChange={(e) => setNewKey(e.target.value)}
            placeholder="Add a fact the AI missed, e.g. voice.business_hours"
            className="h-8 max-w-sm text-xs"
            onKeyDown={(e) => {
              if (e.key === "Enter" && newKey.trim()) {
                setFacts((prev) => [
                  ...prev,
                  {
                    key: normalizeFactKey(newKey),
                    value: "",
                    source: "team",
                    confidence: "high",
                    confirmed: true,
                  },
                ]);
                setNewKey("");
              }
            }}
          />
          <Button
            size="sm"
            variant="ghost"
            disabled={!newKey.trim()}
            onClick={() => {
              setFacts((prev) => [
                ...prev,
                {
                  key: normalizeFactKey(newKey),
                  value: "",
                  source: "team",
                  confidence: "high",
                  confirmed: true,
                },
              ]);
              setNewKey("");
            }}
          >
            <Plus /> Add
          </Button>
        </div>
      </Panel>

      {props.diagnostic && (
        <div className="rounded-xl border bg-card shadow-card">
          <button
            type="button"
            onClick={() => setShowDiag((s) => !s)}
            className="flex w-full items-center justify-between px-5 py-3 text-sm font-medium"
          >
            <span className="flex items-center gap-2">
              Extraction details
              {props.diagnostic.failed > 0 && (
                <Chip tone="danger">{props.diagnostic.failed} failed</Chip>
              )}
            </span>
            <ChevronDown className={cn("h-4 w-4 transition-transform", showDiag && "rotate-180")} />
          </button>
          {showDiag && (
            <div className="space-y-3 border-t px-5 py-4 text-xs">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  ["Parts read", props.diagnostic.chunks.length],
                  ["Raw facts", props.diagnostic.rawFactCount],
                  ["After merging", facts.length],
                  ["Conflicts", props.contradictions.length],
                ].map(([l, v]) => (
                  <div key={l as string} className="rounded-lg bg-muted px-3 py-2">
                    <div className="text-muted-foreground">{l}</div>
                    <div className="text-lg font-semibold tabular-nums">{v}</div>
                  </div>
                ))}
              </div>
              <div className="space-y-1">
                {props.diagnostic.chunks.map((c, i) => {
                  const r = props.diagnostic!.results[i];
                  const failed = r?.rawResponse.startsWith("ERROR:");
                  return (
                    <div
                      key={i}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-1.5"
                    >
                      <span>
                        Part {i + 1} · {SOURCE_META[c.sourceLabel].title} ·{" "}
                        {c.text.length.toLocaleString()} chars
                      </span>
                      <span className={cn("text-muted-foreground", failed && "text-danger")}>
                        {failed
                          ? r.rawResponse
                          : `${r?.facts.length ?? 0} facts · overlap ${c.overlapWithPrev} · retries ${r?.retries ?? 0}`}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      <StepNav onBack={props.onBack} onNext={props.onNext} nextLabel="Client questions" />
    </div>
  );
}

/* ─────────────────────────── Step 3: Questions ─────────────────────────── */

const INPUT_TYPE_LABELS: Record<ProposedQuestionField["inputType"], string> = {
  text: "Short text",
  textarea: "Long text",
  email: "Email",
  tel: "Phone",
  url: "Link",
  choice: "Choice",
  group: "List (add another)",
};

/** Edits a question's answer boxes. A "List" holds its own sub-boxes, repeated per entry. */
function FieldsEditor({
  fields,
  onChange,
  allowGroup,
}: {
  fields: ProposedQuestionField[];
  onChange: (fields: ProposedQuestionField[]) => void;
  allowGroup?: boolean;
}) {
  const set = (i: number, p: Partial<ProposedQuestionField>) =>
    onChange(fields.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const types = Object.entries(INPUT_TYPE_LABELS).filter(([k]) => allowGroup || k !== "group");

  return (
    <div className="space-y-2">
      {fields.map((f, fi) => (
        <div key={fi} className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={f.label}
              onChange={(e) => set(fi, { label: e.target.value })}
              className="h-8 min-w-40 flex-1 text-sm"
            />
            <select
              value={f.inputType}
              onChange={(e) => {
                const t = e.target.value as ProposedQuestionField["inputType"];
                set(fi, {
                  inputType: t,
                  options:
                    t === "choice" ? (f.options?.length ? f.options : ["Yes", "No"]) : undefined,
                  itemLabel: t === "group" ? (f.itemLabel ?? "Entry") : undefined,
                  subfields:
                    t === "group"
                      ? f.subfields?.length
                        ? f.subfields
                        : [{ key: "name", label: "Name", inputType: "text" }]
                      : undefined,
                });
              }}
              className="h-8 rounded-md border bg-card px-2 text-xs"
            >
              {types.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
            {f.inputType === "choice" && (
              <Input
                value={(f.options ?? []).join(", ")}
                onChange={(e) =>
                  set(fi, {
                    options: e.target.value
                      .split(",")
                      .map((o) => o.trim())
                      .filter(Boolean),
                  })
                }
                placeholder="Option A, Option B"
                className="h-8 w-48 text-xs"
              />
            )}
            {f.inputType === "group" && (
              <Input
                value={f.itemLabel ?? ""}
                onChange={(e) => set(fi, { itemLabel: e.target.value })}
                placeholder="Each entry is a… (e.g. Location)"
                className="h-8 w-48 text-xs"
              />
            )}
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8"
              aria-label="Remove field"
              disabled={fields.length === 1}
              onClick={() => onChange(fields.filter((_, j) => j !== fi))}
            >
              <X />
            </Button>
          </div>
          {f.inputType === "group" && (
            <div className="ml-4 border-l-2 pl-3">
              <div className="mb-1 text-[11px] font-medium text-muted-foreground">
                Boxes for each {(f.itemLabel || "entry").toLowerCase()}
              </div>
              <FieldsEditor
                fields={f.subfields ?? []}
                onChange={(subfields) => set(fi, { subfields })}
              />
            </div>
          )}
        </div>
      ))}
      <Button
        size="sm"
        variant="ghost"
        onClick={() =>
          onChange([
            ...fields,
            {
              key: `field_${fields.length + 1}_${Date.now() % 1000}`,
              label: "New field",
              inputType: "text",
            },
          ])
        }
      >
        <Plus /> {allowGroup ? "Add field" : "Add box"}
      </Button>
    </div>
  );
}

function QuestionsStep(props: {
  questions: ProposedQuestion[];
  setQuestions: React.Dispatch<React.SetStateAction<ProposedQuestion[]>>;
  sowText: string;
  modules: string[];
  confirmedFacts: Array<{ key: string; value: string }>;
  plan: PlanQuestionsResult | null;
  setAside: PlanQuestionsResult["setAside"];
  setSetAside: React.Dispatch<React.SetStateAction<PlanQuestionsResult["setAside"]>>;
  planning: boolean;
  planStale: boolean;
  researchOnline: boolean;
  setResearchOnline: (v: boolean) => void;
  onReplan: () => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const { questions, setQuestions } = props;
  const [expanded, setExpanded] = useState<string | null>(null);
  const [expandedRulebook, setExpandedRulebook] = useState<string | null>(null);
  // Questions the checklist (or an earlier question) already asks: they're left
  // out when the onboarding is generated, so show that now.
  const repeats = useMemo(() => {
    const out = new Map<string, string>();
    const covered = props.plan?.covered ?? [];
    const skipped = props.plan?.skipped ?? [];
    const unique = new Set(dedupeQuestions(questions).map((q) => q.id));
    for (const q of questions) {
      const allBlocked = [...covered, ...skipped];
      const c = allBlocked.length ? coveringPreset(q, allBlocked) : undefined;
      if (c) out.set(q.id, `Duplicate of rulebook (“${c.title}”) — will not be sent`);
      else if (!unique.has(q.id)) out.set(q.id, "Duplicate of another question in your list");
    }
    return out;
  }, [questions, props.plan]);

  function findDuplicateReason(candidate: ProposedQuestion): string | null {
    const covered = [...(props.plan?.covered ?? []), ...(props.plan?.skipped ?? [])];
    const c = covered.length ? coveringPreset(candidate, covered) : undefined;
    if (c) return `Duplicate: already covered by rulebook (“${c.title}”)`;
    const probe = { ...candidate, id: "__dup_probe__" };
    const kept = dedupeQuestions([...questions, probe]);
    if (!kept.some((k) => k.id === "__dup_probe__")) {
      return "Duplicate: repeats an existing question in your list";
    }
    return null;
  }

  function update(id: string, p: Partial<ProposedQuestion>) {
    // Block editing a question into a duplicate of the rulebook or another question.
    if (p.title !== undefined || p.module !== undefined) {
      const current = questions.find((q) => q.id === id);
      if (current) {
        const candidate = { ...current, ...p };
        const others = questions.filter((q) => q.id !== id);
        const covered = [...(props.plan?.covered ?? []), ...(props.plan?.skipped ?? [])];
        const c = covered.length ? coveringPreset(candidate, covered) : undefined;
        const probe = { ...candidate, id: "__edit_probe__" };
        const kept = dedupeQuestions([...others, probe]);
        if (c) {
          toast.warning(`Already covered by rulebook (“${c.title}”) — duplicates are not allowed.`);
        } else if (!kept.some((k) => k.id === "__edit_probe__")) {
          toast.warning("This repeats another question in your list — duplicates are not allowed.");
        }
      }
    }
    // An AI question you change is yours now: a re-plan keeps it.
    setQuestions((prev) =>
      prev.map((q) =>
        q.id === id
          ? {
              ...q,
              ...p,
              ...(q.origin === "plan" || q.origin === "document" ? { edited: true } : {}),
            }
          : q,
      ),
    );
  }

  function restore(i: number) {
    const item = props.setAside[i];
    if (!item) return;
    const dup = findDuplicateReason(item.question);
    if (dup) {
      toast.warning(`${dup} — not added.`, { duration: 6000 });
      return;
    }
    setQuestions((prev) => [
      ...prev,
      {
        ...withUniqueId({ ...item.question, id: "" }),
        origin: "manual" as const,
        edited: true,
        included: true,
      },
    ]);
    props.setSetAside((prev) => prev.filter((_, j) => j !== i));
    toast.success(`Restored “${item.question.title}”`);
  }
  const isDraft = props.planning && !props.plan;

  function addQuestion() {
    const id = newQuestionId();
    setQuestions((prev) => [
      ...prev,
      {
        id,
        title: "New question",
        description: "",
        module: "core",
        type: "info",
        gate: "access_compliance",
        fields: [{ key: "answer", label: "Your answer", inputType: "text" }],
        origin: "manual",
      },
    ]);
    setExpanded(id);
  }

  return (
    <div className="animate-fade-up">
      <PlanSummary
        plan={props.plan}
        planning={props.planning}
        stale={props.planStale}
        researchOnline={props.researchOnline}
        setResearchOnline={props.setResearchOnline}
        onReplan={props.onReplan}
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          <Panel
            title={`Additional questions (pick & choose) · ${questions.filter((q) => q.included !== false).length} of ${questions.length} selected`}
            description={
              isDraft
                ? "Preparing your project-specific questions from the scope and documents..."
                : "One unified list of project-specific questions. Required items are auto-selected; check or uncheck any others, or click a question to see and edit its boxes."
            }
            actions={
              <div className="flex flex-wrap items-center gap-1.5">
                {questions.length > 0 && (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setQuestions((prev) => prev.map((q) => ({ ...q, included: true })))
                      }
                    >
                      Select all
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setQuestions((prev) =>
                          prev.map((q) => ({
                            ...q,
                            included:
                              q.origin === "manual" ||
                              q.origin === "assistant" ||
                              Boolean(q.edited) ||
                              q.priority === "must",
                          })),
                        )
                      }
                    >
                      Required only
                    </Button>
                  </>
                )}
                <Button size="sm" variant="outline" onClick={addQuestion}>
                  <Plus /> Add question
                </Button>
              </div>
            }
            bodyClassName="p-3"
          >
            {questions.length === 0 ? (
              <p className="px-2 py-8 text-center text-sm text-muted-foreground">
                No extra questions. The rulebook checklist below still applies. Add one, or ask the
                assistant.
              </p>
            ) : (
              <div className="space-y-2">
                {questions.map((q) => {
                  const open = expanded === q.id;
                  const isIncluded = q.included !== false;
                  return (
                    <div
                      key={q.id}
                      className={cn(
                        "rounded-lg border transition-opacity",
                        open && "border-primary/40 shadow-card",
                        !isIncluded && "opacity-60",
                      )}
                    >
                      <div className="flex items-start gap-2.5 p-3">
                        <Checkbox
                          checked={isIncluded}
                          onCheckedChange={(checked) =>
                            update(q.id, { included: Boolean(checked) })
                          }
                          aria-label={`Include ${q.title}`}
                          className="mt-0.5"
                        />
                        <button
                          type="button"
                          onClick={() => setExpanded(open ? null : q.id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="text-sm font-medium">{q.title}</div>
                          {q.prevents && (
                            <div className="mt-1 text-xs text-muted-foreground">
                              <span className="font-medium text-foreground/70">Prevents: </span>
                              {q.prevents}
                            </div>
                          )}
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {q.priority && q.origin === "plan" && (
                              <Chip tone={q.priority === "must" ? "warning" : undefined}>
                                {q.priority === "must" ? "Must ask" : "Good to ask"}
                              </Chip>
                            )}
                            {(q.origin === "manual" || q.origin === "assistant") && (
                              <Chip>
                                {q.origin === "manual" ? "Added by you" : "From assistant"}
                              </Chip>
                            )}
                            {q.origin === "document" && !q.edited && (
                              <Chip>From the documents</Chip>
                            )}
                            {q.origin === "plan" && <Chip tone="brand">Added by the plan</Chip>}
                            {repeats.has(q.id) && (
                              <span
                                title={`${repeats.get(q.id)}. It will be left out when you generate.`}
                              >
                                <Chip tone="warning">Repeat: left out on generate</Chip>
                              </span>
                            )}
                            {q.edited && q.origin !== "manual" && q.origin !== "assistant" && (
                              <Chip>Edited by you</Chip>
                            )}
                            <Chip tone="brand">{MODULE_LABELS[q.module] ?? q.module}</Chip>
                            <Chip>{GATE_LABELS[q.gate as GateKey] ?? q.gate}</Chip>
                            {q.fields.map((f) => (
                              <Chip key={f.key} tone="info">
                                {f.label}
                              </Chip>
                            ))}
                          </div>
                        </button>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label="Edit"
                          onClick={() => setExpanded(open ? null : q.id)}
                        >
                          <ChevronDown
                            className={cn("transition-transform", open && "rotate-180")}
                          />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label="Remove question"
                          onClick={() => setQuestions((prev) => prev.filter((x) => x.id !== q.id))}
                        >
                          <Trash2 className="text-muted-foreground" />
                        </Button>
                      </div>

                      {open && (
                        <div className="space-y-4 border-t bg-muted/30 p-4 animate-fade-in">
                          {q.sourceQuote && (
                            <blockquote className="border-l-2 border-primary/40 pl-3 text-xs italic text-muted-foreground">
                              From the scope: &ldquo;{q.sourceQuote}&rdquo;
                            </blockquote>
                          )}
                          <div className="grid gap-1.5">
                            <Label>Question</Label>
                            <Input
                              value={q.title}
                              onChange={(e) => update(q.id, { title: e.target.value })}
                            />
                          </div>
                          <div className="grid gap-1.5">
                            <Label>Why we need it (shown to the client)</Label>
                            <Textarea
                              rows={2}
                              value={q.description}
                              onChange={(e) => update(q.id, { description: e.target.value })}
                            />
                          </div>
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div className="grid gap-1.5">
                              <Label>Module</Label>
                              <select
                                value={q.module}
                                onChange={(e) => update(q.id, { module: e.target.value })}
                                className="h-9 rounded-md border bg-card px-2 text-sm"
                              >
                                {MODULES.map((m) => (
                                  <option key={m} value={m}>
                                    {MODULE_LABELS[m]}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="grid gap-1.5">
                              <Label>Stage</Label>
                              <select
                                value={q.gate}
                                onChange={(e) =>
                                  update(q.id, {
                                    gate: e.target.value as ProposedQuestion["gate"],
                                  })
                                }
                                className="h-9 rounded-md border bg-card px-2 text-sm"
                              >
                                {GATE_ORDER.map((g) => (
                                  <option key={g} value={g}>
                                    {GATE_LABELS[g]}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                          <div className="space-y-2">
                            <Label>Answer fields</Label>
                            <FieldsEditor
                              fields={q.fields}
                              onChange={(fields) => update(q.id, { fields })}
                              allowGroup
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>

          {(() => {
            const clientPresets = (props.plan?.covered ?? []).filter((c) => c.owner === "client");
            if (clientPresets.length === 0) return null;
            return (
              <Panel
                title={`Rulebook questions (auto-included) · ${clientPresets.length}`}
                description="Built-in onboarding questions automatically sent to the client. Click any question to see exactly what is asked."
                bodyClassName="p-3"
              >
                <div className="space-y-2">
                  {clientPresets.map((c, idx) => {
                    const key = c.template_key ?? `${c.title}-${idx}`;
                    const open = expandedRulebook === key;
                    const content = c.template_key
                      ? getRequirementContent(c.template_key)
                      : undefined;
                    return (
                      <div key={key} className="rounded-lg border bg-muted/20">
                        <button
                          type="button"
                          onClick={() => setExpandedRulebook(open ? null : key)}
                          className="flex w-full items-start justify-between gap-2 p-3 text-left"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-medium">{c.title}</div>
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              <Chip tone="brand">{MODULE_LABELS[c.module] ?? c.module}</Chip>
                              {c.gate && <Chip>{GATE_LABELS[c.gate as GateKey] ?? c.gate}</Chip>}
                              {c.fields.map((f) => (
                                <Chip key={f} tone="info">
                                  {f}
                                </Chip>
                              ))}
                            </div>
                          </div>
                          <ChevronDown
                            className={cn(
                              "mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                              open && "rotate-180",
                            )}
                          />
                        </button>
                        {open && content && (
                          <div className="space-y-2.5 border-t bg-card/70 px-3 py-3 text-xs">
                            {content.why && (
                              <div>
                                <span className="font-semibold text-foreground/80">
                                  Why we ask:{" "}
                                </span>
                                <span className="text-muted-foreground">{content.why}</span>
                              </div>
                            )}
                            {content.fields && content.fields.length > 0 && (
                              <div>
                                <div className="mb-1 font-semibold text-foreground/80">
                                  What the client fills in:
                                </div>
                                <ul className="space-y-1 pl-3">
                                  {content.fields.map((f) => (
                                    <li key={f.key} className="list-disc text-muted-foreground">
                                      <span className="font-medium text-foreground">{f.label}</span>
                                      {f.hint ? ` — ${f.hint}` : ""}
                                      {f.options?.length ? ` (${f.options.join(" / ")})` : ""}
                                      {f.subfields?.length
                                        ? ` [Repeatable: ${f.subfields.map((s) => s.label).join(", ")}]`
                                        : ""}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {content.steps && content.steps.length > 0 && (
                              <div>
                                <div className="mb-1 font-semibold text-foreground/80">
                                  Instructions shown to client:
                                </div>
                                <ol className="space-y-0.5 pl-4">
                                  {content.steps.map((s, si) => (
                                    <li key={si} className="list-decimal text-muted-foreground">
                                      {s}
                                    </li>
                                  ))}
                                </ol>
                              </div>
                            )}
                            {content.review && (
                              <div>
                                <div className="mb-1 font-semibold text-foreground/80">
                                  Approval text:
                                </div>
                                <p className="whitespace-pre-wrap text-muted-foreground">
                                  {content.review}
                                </p>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </Panel>
            );
          })()}

          {props.setAside.length > 0 && (
            <details className="rounded-xl border bg-card p-4 text-sm">
              <summary className="cursor-pointer font-medium text-muted-foreground">
                Show {props.setAside.length} skipped duplicate
                {props.setAside.length === 1 ? "" : "s"} (already covered)
              </summary>
              <div className="mt-3 space-y-2">
                {props.setAside.map((a, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-3 rounded-lg border border-dashed p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium">{a.question.title}</div>
                      <div className="mt-0.5 text-xs text-muted-foreground">{a.reason}</div>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => restore(i)}>
                      <Plus /> Restore
                    </Button>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>

        <AssistantPanel
          planning={props.planning}
          questions={questions}
          setQuestions={setQuestions}
          sowText={props.sowText}
          modules={props.modules}
          confirmedFacts={props.confirmedFacts}
          covered={props.plan?.covered ?? []}
          coveredTitles={(props.plan?.covered ?? []).map((c) => c.title)}
        />
      </div>

      <div className="mt-6">
        <StepNav onBack={props.onBack} onNext={props.onNext} nextLabel="Review & generate" />
      </div>
    </div>
  );
}

/** Elapsed time while the planner runs, so a long wait doesn't look like a hang. */
function PlanTimer() {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setSec((x) => x + 1), 1000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <p className="text-xs tabular-nums">
      {Math.floor(sec / 60)}:{String(sec % 60).padStart(2, "0")} elapsed
      {sec > 150 ? " · still working (large scopes and web research take longer)" : ""}
    </p>
  );
}

/** What the planner studied, what it found, and the preset checklist it worked around. */
function PlanSummary(props: {
  plan: PlanQuestionsResult | null;
  planning: boolean;
  stale: boolean;
  researchOnline: boolean;
  setResearchOnline: (v: boolean) => void;
  onReplan: () => void;
}) {
  const { plan, planning } = props;
  const [show, setShow] = useState<"deliverables" | "covered" | "research" | null>(null);
  const clientCovered = plan?.covered.filter((c) => c.owner === "client") ?? [];

  return (
    <div className="mb-6 rounded-xl border bg-card p-4 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Sparkles className="h-4 w-4 text-primary" /> Question plan
          </div>
          {planning ? (
            <div className="mt-2 space-y-1 text-sm text-muted-foreground">
              <div className="flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                Studying the whole scope, deliverable by deliverable…
              </div>
              <p className="text-xs">
                Checking the preset checklist
                {props.researchOnline ? ", researching the platforms online" : ""} and looking for
                anything that could hold the project up later. This usually takes 1–3 minutes
                {props.researchOnline ? " with research on" : ""}. The drafts below are kept; the
                plan adds to them.
              </p>
              <PlanTimer />
            </div>
          ) : plan ? (
            <p className="mt-1 text-sm text-muted-foreground">
              Found {plan.deliverables.length} deliverable
              {plan.deliverables.length === 1 ? "" : "s"} in the scope. The preset checklist already
              asks the client {clientCovered.length} thing
              {clientCovered.length === 1 ? "" : "s"}, so these questions only cover what it misses
              {plan.removedAsCovered > 0
                ? ` (${plan.removedAsCovered} repeat${plan.removedAsCovered === 1 ? " was" : "s were"} removed)`
                : ""}
              .
            </p>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">
              These are the first-read drafts. Plan the questions to study the whole scope against
              the preset checklist.
            </p>
          )}
          {plan && !planning && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setShow(show === "deliverables" ? null : "deliverables")}
                className="rounded-full border px-2.5 py-0.5 text-xs hover:bg-muted"
              >
                {plan.deliverables.length} deliverables
              </button>
              <button
                type="button"
                onClick={() => setShow(show === "covered" ? null : "covered")}
                className="rounded-full border px-2.5 py-0.5 text-xs hover:bg-muted"
              >
                {clientCovered.length} on the preset checklist
              </button>
              {plan.platforms.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShow(show === "research" ? null : "research")}
                  className="rounded-full border px-2.5 py-0.5 text-xs hover:bg-muted"
                >
                  {plan.research.used ? "Researched" : "Platforms"}: {plan.platforms.join(", ")}
                </button>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-col items-end gap-2">
          <Button size="sm" onClick={props.onReplan} disabled={planning}>
            {planning ? <Loader2 className="animate-spin" /> : <Sparkles />}
            {plan ? "Re-plan questions" : "Plan questions"}
          </Button>
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={props.researchOnline}
              onChange={(e) => props.setResearchOnline(e.target.checked)}
            />
            Research platforms online
          </label>
          {plan && props.stale && !planning && (
            <span className="text-[11px] text-warning">
              Facts or modules changed since this plan
            </span>
          )}
        </div>
      </div>

      {plan && show === "deliverables" && (
        <ul className="mt-3 grid gap-1 border-t pt-3 text-sm sm:grid-cols-2">
          {plan.deliverables.map((d, i) => (
            <li key={i} className="flex items-center gap-2">
              <Chip tone="brand">{MODULE_LABELS[d.module] ?? d.module}</Chip>
              <span className="truncate">{d.name}</span>
            </li>
          ))}
        </ul>
      )}
      {plan && show === "covered" && (
        <ul className="mt-3 space-y-1 border-t pt-3 text-sm">
          {clientCovered.map((c, i) => (
            <li key={i}>
              <span className="font-medium">{c.title}</span>
              {c.fields.length > 0 && (
                <span className="text-xs text-muted-foreground"> · {c.fields.join(", ")}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {plan && show === "research" && (
        <div className="mt-3 max-h-72 overflow-y-auto whitespace-pre-wrap border-t pt-3 text-xs text-muted-foreground">
          {plan.research.notes ??
            (plan.research.error
              ? `Online research failed: ${plan.research.error}. Built-in know-how was used for these platforms.`
              : "Online research was off. Built-in know-how was used for these platforms.")}
        </div>
      )}
    </div>
  );
}

type ChatMessage = {
  role: "admin" | "ai";
  text: string;
  proposal?: QuestionProposal | null;
  /** pending: waiting for Mahad. applied / dismissed / replaced: settled. */
  status?: "pending" | "applied" | "dismissed" | "replaced";
  note?: string;
};

/**
 * A conversation about the client questions. The assistant discusses and
 * recommends; anything it wants to add, edit or remove arrives as a proposal
 * that changes nothing until Mahad clicks Apply.
 */
function AssistantPanel({
  planning,
  questions,
  setQuestions,
  sowText,
  modules,
  confirmedFacts,
  covered,
  coveredTitles,
}: {
  planning: boolean;
  questions: ProposedQuestion[];
  setQuestions: React.Dispatch<React.SetStateAction<ProposedQuestion[]>>;
  sowText: string;
  modules: string[];
  confirmedFacts: Array<{ key: string; value: string }>;
  covered: CoveredRequirement[];
  coveredTitles: string[];
}) {
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      return JSON.parse(window.localStorage.getItem(CHAT_KEY) ?? "[]") as ChatMessage[];
    } catch {
      return [];
    }
  });
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(CHAT_KEY, JSON.stringify(messages.slice(-40)));
    } catch {
      // Storage full: the conversation just isn't kept.
    }
    const box = scrollRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [messages, loading]);

  const titleOf = (id: string) =>
    questions.find((q) => q.id === id)?.title ?? "(question no longer in the list)";

  async function send(text?: string) {
    const msg = (text ?? input).trim();
    if (!msg || loading) return;
    setInput("");
    const history = messages.map((m) => ({
      role: m.role,
      text:
        m.proposal && m.status
          ? `${m.text}\n[Your proposal, ${m.status === "pending" ? "waiting for Mahad" : m.status}: ${[
              ...m.proposal.add.map((q) => `add "${q.title}"`),
              ...m.proposal.update.map((u) => `edit "${titleOf(u.id)}" (${u.change})`),
              ...m.proposal.remove.map((r) => `remove "${titleOf(r.id)}"`),
            ].join("; ")}]`
          : m.text,
    }));
    setMessages((m) => [...m, { role: "admin", text: msg }]);
    setLoading(true);
    try {
      const res = await adminQuestionChatFn({
        data: {
          message: msg,
          history,
          currentQuestions: questions,
          sowSummary: sowText,
          modules,
          confirmedFacts,
          coveredTitles,
        },
      });
      setMessages((m) => [
        // A new proposal replaces one still waiting.
        ...m.map((x) =>
          x.status === "pending" && res.proposal ? { ...x, status: "replaced" as const } : x,
        ),
        {
          role: "ai",
          text: res.reply,
          proposal: res.proposal,
          status: res.proposal ? "pending" : undefined,
        },
      ]);
    } catch (err) {
      setMessages((m) => [
        ...m,
        {
          role: "ai",
          text: `Sorry, that failed: ${err instanceof Error ? err.message : "unknown error"}`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function apply(index: number) {
    const p = messages[index]?.proposal;
    if (!p) return;
    const present = new Set(questions.map((q) => q.id));
    const updates = new Map(
      p.update.filter((u) => present.has(u.id)).map((u) => [u.id, u.question]),
    );
    const removes = new Set(p.remove.filter((r) => present.has(r.id)).map((r) => r.id));
    const missing = p.update.length - updates.size + (p.remove.length - removes.size);
    const skippedDups: string[] = [];
    const toAdd: ProposedQuestion[] = [];
    for (const q of p.add) {
      const c = covered.length ? coveringPreset(q, covered) : undefined;
      const probe = { ...q, id: "__dup_probe__" };
      const kept = dedupeQuestions([...questions, ...toAdd, probe]);
      if (c) {
        skippedDups.push(`“${q.title}” (already in rulebook: “${c.title}”)`);
      } else if (!kept.some((k) => k.id === "__dup_probe__")) {
        skippedDups.push(`“${q.title}” (already in your list)`);
      } else {
        toAdd.push({
          ...withUniqueId({ ...q, id: "" }),
          origin: "assistant" as const,
          included: true,
        });
      }
    }
    setQuestions((prev) => [
      ...prev
        .filter((q) => !removes.has(q.id))
        .map((q) => {
          const u = updates.get(q.id);
          // An edited question is now Mahad's, so a re-plan keeps it.
          return u ? { ...u, id: q.id, origin: "assistant" as const } : q;
        }),
      ...toAdd,
    ]);
    if (skippedDups.length > 0) {
      toast.warning(
        `Skipped duplicate${skippedDups.length > 1 ? "s" : ""}: ${skippedDups.join(", ")}`,
        {
          duration: 7000,
        },
      );
    }
    setMessages((m) =>
      m.map((x, i) =>
        i === index
          ? {
              ...x,
              status: "applied",
              note: missing
                ? `${missing} change${missing === 1 ? "" : "s"} skipped: the question was already removed or edited.`
                : undefined,
            }
          : x,
      ),
    );
    toast.success("Changes applied to the client questions");
  }

  function dismiss(index: number) {
    setMessages((m) => m.map((x, i) => (i === index ? { ...x, status: "dismissed" } : x)));
  }

  return (
    <div className="flex h-fit flex-col rounded-2xl border bg-card lg:sticky lg:top-6">
      <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-soft text-primary">
            <Bot className="h-4 w-4" />
          </span>
          <div>
            <div className="text-sm font-semibold">Question assistant</div>
            <div className="text-[11px] text-muted-foreground">
              Talk it through first. Nothing changes until you apply it.
            </div>
          </div>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => setMessages([])}
            className="text-[11px] font-medium text-muted-foreground hover:text-foreground"
          >
            Clear chat
          </button>
        )}
      </div>
      {planning && (
        <div className="flex items-center gap-2 border-b bg-brand-soft px-4 py-2 text-[11px] text-primary">
          <Loader2 className="h-3 w-3 animate-spin" />
          The question plan is running. You can keep discussing; applying waits for the plan.
        </div>
      )}
      <div
        ref={scrollRef}
        className="max-h-[28rem] min-h-40 space-y-3 overflow-y-auto px-4 py-3 text-sm"
      >
        {messages.length === 0 && (
          <div className="space-y-1.5">
            <p className="text-xs text-muted-foreground">Try asking:</p>
            {[
              "What's missing from these questions for the booking integration?",
              "Which of these questions could confuse the client?",
              "Should the A2P questions be asked before kickoff?",
            ].map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setInput(q)}
                className="block w-full rounded-xl border border-dashed px-3 py-2 text-left text-xs text-muted-foreground hover:border-primary hover:text-foreground"
              >
                {q}
              </button>
            ))}
          </div>
        )}
        {messages.map((m, i) => (
          <div
            key={i}
            className={cn("flex flex-col", m.role === "admin" ? "items-end" : "items-start")}
          >
            <div
              className={cn(
                "max-w-[90%] whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-[13px] leading-relaxed",
                m.role === "admin"
                  ? "rounded-br-md bg-primary text-primary-foreground"
                  : "rounded-bl-md bg-muted",
              )}
            >
              {m.text}
            </div>
            {m.proposal && (
              <ProposalCard
                proposal={m.proposal}
                status={m.status}
                note={m.note}
                titleOf={titleOf}
                onApply={() => apply(i)}
                applyBlocked={planning}
                onDismiss={() => dismiss(i)}
                onDiscuss={() => setInput("About that proposal: ")}
              />
            )}
          </div>
        ))}
        {loading && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Thinking…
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
                send();
              }
            }}
            rows={2}
            placeholder="Discuss the questions, or ask for a change…"
            className="min-h-0 resize-none text-sm"
          />
          <Button
            size="icon"
            onClick={() => send()}
            disabled={loading || !input.trim()}
            aria-label="Send"
          >
            <Send />
          </Button>
        </div>
        <p className="mt-1.5 text-[11px] text-muted-foreground">
          Enter to send, Shift+Enter for a new line.
        </p>
      </div>
    </div>
  );
}

function ProposalCard({
  proposal,
  status,
  note,
  titleOf,
  onApply,
  onDismiss,
  onDiscuss,
  applyBlocked,
}: {
  proposal: QuestionProposal;
  status?: ChatMessage["status"];
  note?: string;
  titleOf: (id: string) => string;
  onApply: () => void;
  onDismiss: () => void;
  onDiscuss: () => void;
  applyBlocked?: boolean;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const pending = status === "pending";
  const rows = [
    ...proposal.add.map((q, i) => ({
      key: `a${i}`,
      icon: <Plus className="h-3.5 w-3.5 text-success" />,
      label: "Add",
      title: q.title,
      detail: q,
      why: q.prevents,
    })),
    ...proposal.update.map((u) => ({
      key: `u${u.id}`,
      icon: <Pencil className="h-3.5 w-3.5 text-primary" />,
      label: "Edit",
      title: titleOf(u.id),
      detail: u.question,
      why: u.change,
    })),
    ...proposal.remove.map((r) => ({
      key: `r${r.id}`,
      icon: <Trash2 className="h-3.5 w-3.5 text-danger" />,
      label: "Remove",
      title: titleOf(r.id),
      detail: null as ProposedQuestion | null,
      why: r.reason,
    })),
  ];
  return (
    <div
      className={cn(
        "mt-2 w-full rounded-xl border bg-card p-3 text-xs",
        pending ? "border-primary/40" : "opacity-70",
      )}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="font-semibold">Proposed changes</span>
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-[10px] font-medium",
            pending && "bg-brand-soft text-primary",
            status === "applied" && "bg-success-soft text-success",
            (status === "dismissed" || status === "replaced") && "bg-muted text-muted-foreground",
          )}
        >
          {pending
            ? "Waiting for you"
            : status === "applied"
              ? "Applied"
              : status === "replaced"
                ? "Replaced by a newer proposal"
                : "Not applied"}
        </span>
      </div>
      {proposal.summary && <p className="mb-2 text-muted-foreground">{proposal.summary}</p>}
      <ul className="space-y-1.5">
        {rows.map((r) => (
          <li key={r.key} className="rounded-lg border px-2.5 py-1.5">
            <button
              type="button"
              className="flex w-full items-start gap-2 text-left"
              onClick={() => setOpen(open === r.key ? null : r.key)}
              disabled={!r.detail}
            >
              <span className="mt-0.5">{r.icon}</span>
              <span className="min-w-0 flex-1">
                <span className="font-medium">{r.label}:</span> {r.title}
                {r.why && <span className="block text-muted-foreground">{r.why}</span>}
              </span>
              {r.detail && (
                <ChevronDown
                  className={cn(
                    "mt-0.5 h-3.5 w-3.5 shrink-0 transition-transform",
                    open === r.key && "rotate-180",
                  )}
                />
              )}
            </button>
            {r.detail && open === r.key && (
              <div className="mt-1.5 space-y-1 border-t pt-1.5 text-muted-foreground">
                {r.detail.title !== r.title && (
                  <div className="text-foreground">New title: {r.detail.title}</div>
                )}
                {r.detail.description && <div>{r.detail.description}</div>}
                <div>
                  {MODULE_LABELS[r.detail.module] ?? r.detail.module} ·{" "}
                  {GATE_LABELS[r.detail.gate as GateKey]} ·{" "}
                  {r.detail.priority === "should" ? "Good to ask" : "Must ask"}
                </div>
                <ul className="list-disc pl-4">
                  {r.detail.fields.map((f) => (
                    <li key={f.key}>
                      {f.label}
                      {f.inputType === "choice" && f.options?.length
                        ? ` (${f.options.join(" / ")})`
                        : ""}
                      {f.subfields?.length
                        ? ` (per ${f.itemLabel ?? "item"}: ${f.subfields.map((x) => x.label).join(", ")})`
                        : ""}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </li>
        ))}
      </ul>
      {note && <p className="mt-2 text-warning">{note}</p>}
      {pending && applyBlocked && (
        <p className="mt-2 text-muted-foreground">
          The question plan is still running. Apply once it arrives, so these changes aren&apos;t
          replaced.
        </p>
      )}
      {pending && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          <Button size="sm" onClick={onApply} disabled={applyBlocked}>
            <Check /> Apply
          </Button>
          <Button size="sm" variant="outline" onClick={onDiscuss}>
            Discuss
          </Button>
          <Button size="sm" variant="ghost" onClick={onDismiss}>
            Not now
          </Button>
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────── Step 4: Generate ─────────────────────────── */

function GenerateStep(props: {
  plan: PlanQuestionsResult | null;
  planStale: boolean;
  projectName: string;
  setProjectName: (v: string) => void;
  modules: string[];
  confirmedCount: number;
  unconfirmedCount: number;
  questions: number;
  creating: boolean;
  created: {
    projectId: string;
    requirementsCount: number;
    customQuestionsSaved: number;
    warnings: string[];
    skipped?: Array<{ template_key: string; title: string; reason: string }>;
  } | null;
  onBack: () => void;
  onGenerate: () => void;
}) {
  const [showChecklist, setShowChecklist] = useState(false);
  const active = Array.from(resolveActiveModules(props.modules)).filter((m) => m !== "core");

  if (props.created) {
    const { projectId } = props.created;
    return (
      <div className="mx-auto max-w-xl rounded-2xl border bg-card p-8 text-center shadow-raised animate-fade-up">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-success-soft text-success">
          <CheckCircle2 className="h-7 w-7" />
        </div>
        <h2 className="mt-4 text-xl font-semibold">{props.projectName} is ready</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {props.created.requirementsCount} requirements created
          {props.created.customQuestionsSaved
            ? `, including ${props.created.customQuestionsSaved} custom question${props.created.customQuestionsSaved === 1 ? "" : "s"}`
            : ""}
          . Send the client their portal link to get started.
        </p>
        {(props.created.skipped?.length ?? 0) > 0 && (
          <details className="mt-4 rounded-lg border p-3 text-left text-xs">
            <summary className="cursor-pointer font-medium">
              {props.created.skipped!.length} rulebook item
              {props.created.skipped!.length === 1 ? " was" : "s were"} left out on purpose
            </summary>
            <ul className="mt-2 space-y-1 text-muted-foreground">
              {props.created.skipped!.map((k) => (
                <li key={k.template_key}>
                  <span className="text-foreground">{k.title}</span>: {k.reason}
                </li>
              ))}
            </ul>
          </details>
        )}
        {props.created.warnings.length > 0 && (
          <div className="mt-4 space-y-1 rounded-lg border border-warning/30 bg-warning-soft p-3 text-left text-xs text-warning">
            {props.created.warnings.map((w) => (
              <div key={w} className="flex gap-2">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {w}
              </div>
            ))}
          </div>
        )}
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button onClick={() => copyPortalLink(projectId)}>
            <Link2 /> Copy portal link
          </Button>
          <Button variant="outline" asChild>
            <Link to="/projects/$projectId" params={{ projectId }}>
              Open project <ArrowRight />
            </Link>
          </Button>
          <Button variant="ghost" asChild>
            <Link to="/portal/$projectId" params={{ projectId }} target="_blank">
              Preview portal <ExternalLink />
            </Link>
          </Button>
        </div>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-5 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          Start another onboarding
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6 animate-fade-up">
      <Panel
        title="Ready to generate"
        description="The rulebook turns this into the client's checklist and opens the first stage."
      >
        <div className="grid gap-1.5">
          <Label htmlFor="pname2">Client / project name</Label>
          <Input
            id="pname2"
            value={props.projectName}
            onChange={(e) => props.setProjectName(e.target.value)}
            className="h-10"
            placeholder="Required"
          />
        </div>
        <dl className="mt-5 divide-y rounded-lg border text-sm">
          <SummaryRow label="Modules">
            {active.length ? (
              <div className="flex flex-wrap justify-end gap-1">
                {active.map((m) => (
                  <Chip key={m} tone="brand">
                    {MODULE_LABELS[m] ?? m}
                  </Chip>
                ))}
              </div>
            ) : (
              <span className="text-muted-foreground">Core only</span>
            )}
          </SummaryRow>
          <SummaryRow label="Confirmed facts">{props.confirmedCount}</SummaryRow>
          <SummaryRow label="Custom questions">{props.questions}</SummaryRow>
          {props.plan && (
            <SummaryRow label="Preset checklist">
              <button
                type="button"
                className="text-primary underline underline-offset-2"
                onClick={() => setShowChecklist((v) => !v)}
              >
                {props.plan.covered.filter((c) => c.owner === "client").length} for the client,{" "}
                {props.plan.covered.filter((c) => c.owner !== "client").length} for DABR
              </button>
            </SummaryRow>
          )}
        </dl>
        {props.plan && showChecklist && (
          <div className="mt-3 rounded-lg border p-3 text-xs">
            {props.planStale && (
              <p className="mb-2 text-warning">
                Facts or modules changed since the last plan; the final list may differ slightly.
              </p>
            )}
            {GATE_ORDER.map((g) => {
              const items = props.plan!.covered.filter(
                (c) => (c.gate ?? "access_compliance") === g,
              );
              if (!items.length) return null;
              return (
                <div key={g} className="mb-2">
                  <div className="font-semibold">{GATE_LABELS[g]}</div>
                  <ul className="mt-0.5 space-y-0.5 text-muted-foreground">
                    {items.map((c, i) => (
                      <li key={i}>
                        {c.owner === "client" ? "Client" : "DABR"} · {c.title}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
        {props.unconfirmedCount > 0 && (
          <p className="mt-3 flex items-center gap-1.5 text-xs text-warning">
            <AlertTriangle className="h-3.5 w-3.5" /> {props.unconfirmedCount} unconfirmed fact
            {props.unconfirmedCount === 1 ? " is" : "s are"} not saved and can&apos;t switch on
            requirements.
          </p>
        )}
      </Panel>
      <InviteEmailWarning />
      <StepNav
        onBack={props.onBack}
        onNext={props.onGenerate}
        nextLabel={props.creating ? "Generating…" : "Generate checklist"}
        nextDisabled={props.creating || !props.projectName.trim()}
        nextIcon={props.creating ? <Loader2 className="animate-spin" /> : <Sparkles />}
      />
    </div>
  );
}

function SummaryRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-2.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}

function StepNav({
  onBack,
  onNext,
  nextLabel,
  nextDisabled,
  nextIcon,
}: {
  onBack: () => void;
  onNext: () => void;
  nextLabel: string;
  nextDisabled?: boolean;
  nextIcon?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between">
      <Button variant="ghost" onClick={onBack}>
        <ArrowLeft /> Back
      </Button>
      <Button onClick={onNext} disabled={nextDisabled} size="lg">
        {nextLabel} {nextIcon ?? <ArrowRight />}
      </Button>
    </div>
  );
}
