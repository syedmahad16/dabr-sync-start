import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import {
  FileText,
  Upload,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Bug,
  Loader2,
  Plus,
  Trash2,
  MessageSquare,
  Send,
} from "lucide-react";
import { chunkText, type TextChunk } from "@/lib/chunker";
import { extractTextFromPdf } from "@/lib/pdf-extract";
import { mergeExtractedFacts, type ExtractedFact, type Contradiction } from "@/lib/canonical";
import {
  extractChunkFn,
  adminQuestionChatFn,
  type ChunkExtractionResult,
  type ProposedQuestion,
} from "@/server/extract";
import { createProjectAndGenerateRequirementsFn } from "@/server/projects";

export const Route = createFileRoute("/admin")({
  component: AdminExtractionPage,
});

interface DiagnosticData {
  chunks: TextChunk[];
  rawResults: ChunkExtractionResult[];
  rawFactCount: number;
  mergedFactCount: number;
}

function AdminExtractionPage() {
  const [projectName, setProjectName] = useState("Glow Wellness Med Spa");
  const [sowText, setSowText] = useState("");
  const [qaText, setQaText] = useState("");
  const [transcriptText, setTranscriptText] = useState("");

  const [isExtracting, setIsExtracting] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [modulesDetected, setModulesDetected] = useState<string[]>([]);
  const [facts, setFacts] = useState<Array<ExtractedFact & { confirmed: boolean }>>([]);
  const [contradictions, setContradictions] = useState<Contradiction[]>([]);
  const [diagnostic, setDiagnostic] = useState<DiagnosticData | null>(null);
  const [showDiagnostic, setShowDiagnostic] = useState(false);
  const [savingProject, setSavingProject] = useState(false);
  const [createdProject, setCreatedProject] = useState<{
    projectId: string;
    requirementsCount: number;
  } | null>(null);
  const [proposedQuestions, setProposedQuestions] = useState<ProposedQuestion[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatMessages, setChatMessages] = useState<Array<{ role: "admin" | "ai"; text: string }>>(
    [],
  );
  const [chatLoading, setChatLoading] = useState(false);

  async function handleFileUpload(file: File | undefined, setter: (val: string) => void) {
    if (!file) return;
    setError(null);
    if (file.type === "application/pdf" || file.name.endsWith(".pdf")) {
      const text = await extractTextFromPdf(file);
      setter(text);
    } else {
      const text = await file.text();
      setter(text);
    }
  }

  async function runExtraction() {
    if (!sowText.trim() && !qaText.trim()) {
      setError("Please provide at least a Scope of Work or Pre-existing Q&A.");
      return;
    }

    setIsExtracting(true);
    setError(null);
    setFacts([]);
    setContradictions([]);
    setDiagnostic(null);

    try {
      const inputs: Array<{ label: "sow" | "preexisting_qa" | "transcript"; text: string }> = [];
      if (sowText.trim()) inputs.push({ label: "sow", text: sowText });
      if (qaText.trim()) inputs.push({ label: "preexisting_qa", text: qaText });
      if (transcriptText.trim()) inputs.push({ label: "transcript", text: transcriptText });

      const allChunks: Array<TextChunk & { sourceLabel: "sow" | "preexisting_qa" | "transcript" }> =
        [];
      for (const inp of inputs) {
        const chunks = chunkText(inp.text, { maxChars: 3500, overlapChars: 300 });
        for (const c of chunks) {
          allChunks.push({ ...c, sourceLabel: inp.label });
        }
      }

      const rawResults: ChunkExtractionResult[] = [];
      const allRawFacts: ExtractedFact[] = [];
      const allQuestions: ProposedQuestion[] = [];
      const moduleSet = new Set<string>();

      for (let i = 0; i < allChunks.length; i++) {
        const chunk = allChunks[i];
        setProgress(`Extracting chunk ${i + 1} of ${allChunks.length} (${chunk.sourceLabel})...`);
        try {
          const res = await extractChunkFn({
            data: {
              chunkIndex: i,
              text: chunk.text,
              sourceLabel: chunk.sourceLabel,
            },
          });
          rawResults.push(res);
          res.modules_detected.forEach((m: string) => moduleSet.add(m));
          allRawFacts.push(...res.facts);
          if (res.proposed_questions?.length) {
            allQuestions.push(...res.proposed_questions);
          }
        } catch (chunkErr) {
          rawResults.push({
            chunkIndex: i,
            modules_detected: [],
            facts: [],
            proposed_questions: [],
            contradictions: [],
            rawResponse: `ERROR: ${chunkErr instanceof Error ? chunkErr.message : "Chunk failed"}`,
            retries: 1,
          });
        }

        // 1200ms pacing between sequential calls to stay under Groq TPM/RPM limits
        if (i < allChunks.length - 1) {
          await new Promise((r) => setTimeout(r, 1200));
        }
      }

      const { facts: merged, contradictions: mergedContradictions } =
        mergeExtractedFacts(allRawFacts);

      setModulesDetected(Array.from(moduleSet));
      setFacts(
        merged.map((f) => ({
          ...f,
          // High-confidence facts auto-accept with a visible flag
          confirmed: f.confidence === "high",
        })),
      );
      setContradictions(mergedContradictions);
      setProposedQuestions(allQuestions);
      setDiagnostic({
        chunks: allChunks,
        rawResults,
        rawFactCount: allRawFacts.length,
        mergedFactCount: merged.length,
      });
      setProgress("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Extraction failed");
    } finally {
      setIsExtracting(false);
    }
  }

  function updateFactValue(index: number, newValue: string) {
    setFacts((prev) => prev.map((f, i) => (i === index ? { ...f, value: newValue } : f)));
  }

  function toggleFactConfirm(index: number) {
    setFacts((prev) => prev.map((f, i) => (i === index ? { ...f, confirmed: !f.confirmed } : f)));
  }

  const confirmedCount = facts.filter((f) => f.confirmed).length;

  async function handleGenerateChecklist() {
    setSavingProject(true);
    setError(null);
    try {
      const res = await createProjectAndGenerateRequirementsFn({
        data: {
          projectName,
          modulesDetected,
          facts,
        },
      });
      setCreatedProject(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate checklist");
    } finally {
      setSavingProject(false);
    }
  }

  async function handleAdminChat() {
    if (!chatInput.trim()) return;
    const msg = chatInput.trim();
    setChatInput("");
    setChatMessages((prev) => [...prev, { role: "admin", text: msg }]);
    setChatLoading(true);
    try {
      const res = await adminQuestionChatFn({
        data: {
          message: msg,
          currentQuestions: proposedQuestions,
          sowSummary: sowText,
        },
      });
      setChatMessages((prev) => [...prev, { role: "ai", text: res.reply }]);
      if (res.new_questions?.length) {
        setProposedQuestions((prev) => [...prev, ...res.new_questions!]);
      }
    } finally {
      setChatLoading(false);
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b pb-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Admin · Phase 2
          </p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">
            AI Extraction &amp; Fact Confirmation
          </h1>
        </div>

        <div className="flex items-center gap-3">
          {diagnostic && (
            <button
              type="button"
              onClick={() => setShowDiagnostic((s) => !s)}
              className="inline-flex items-center gap-1.5 rounded-lg border bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Bug className="h-4 w-4 text-amber-600" />
              Diagnostic Report ({diagnostic.chunks.length} chunks)
            </button>
          )}
        </div>
      </div>

      {/* Project & Inputs */}
      <div className="mb-8 grid gap-6 lg:grid-cols-3">
        <div className="rounded-xl border bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <FileText className="h-4 w-4 text-slate-500" />
              Scope of Work (Primary)
            </label>
            <label className="cursor-pointer inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200">
              <Upload className="h-3.5 w-3.5" />
              PDF / TXT
              <input
                type="file"
                accept=".pdf,.txt,.md"
                className="hidden"
                onChange={(e) => handleFileUpload(e.target.files?.[0], setSowText)}
              />
            </label>
          </div>
          <textarea
            value={sowText}
            onChange={(e) => setSowText(e.target.value)}
            placeholder="Paste Scope of Work text or upload PDF..."
            rows={7}
            className="w-full rounded-lg border p-2.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-400"
          />
        </div>

        <div className="rounded-xl border bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <FileText className="h-4 w-4 text-slate-500" />
              Pre-existing Q&amp;A (Primary)
            </label>
          </div>
          <textarea
            value={qaText}
            onChange={(e) => setQaText(e.target.value)}
            placeholder="Paste any pre-existing client answers or intake notes..."
            rows={7}
            className="w-full rounded-lg border p-2.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-400"
          />
        </div>

        <div className="rounded-xl border bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <FileText className="h-4 w-4 text-slate-400" />
              Fathom Transcript (Optional)
            </label>
            <label className="cursor-pointer inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200">
              <Upload className="h-3.5 w-3.5" />
              PDF / TXT
              <input
                type="file"
                accept=".pdf,.txt,.md"
                className="hidden"
                onChange={(e) => handleFileUpload(e.target.files?.[0], setTranscriptText)}
              />
            </label>
          </div>
          <textarea
            value={transcriptText}
            onChange={(e) => setTranscriptText(e.target.value)}
            placeholder="Optional: paste Fathom call transcript if closed on a call..."
            rows={7}
            className="w-full rounded-lg border p-2.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-400"
          />
        </div>
      </div>

      <div className="mb-8 flex flex-wrap items-center gap-4">
        <input
          type="text"
          value={projectName}
          onChange={(e) => setProjectName(e.target.value)}
          placeholder="Client / Project Name"
          className="rounded-lg border bg-white px-3 py-2 text-sm font-medium text-slate-900"
        />
        <button
          type="button"
          onClick={runExtraction}
          disabled={isExtracting}
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {isExtracting ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4" />
          )}
          {isExtracting ? "Extracting..." : "Run AI Extraction"}
        </button>
        {progress && <span className="text-xs text-slate-600">{progress}</span>}
        {error && <span className="text-xs font-medium text-red-600">{error}</span>}
      </div>

      {/* Diagnostic Report */}
      {showDiagnostic && diagnostic && (
        <div className="mb-8 rounded-xl border border-amber-200 bg-amber-50/50 p-5">
          <h2 className="mb-3 text-sm font-semibold text-amber-900">Internal Diagnostic Report</h2>
          <div className="mb-4 grid grid-cols-2 gap-4 text-xs sm:grid-cols-4">
            <div className="rounded-lg bg-white p-3 border">
              <div className="text-slate-500">Total Chunks</div>
              <div className="mt-1 text-lg font-bold">{diagnostic.chunks.length}</div>
            </div>
            <div className="rounded-lg bg-white p-3 border">
              <div className="text-slate-500">Raw Facts</div>
              <div className="mt-1 text-lg font-bold">{diagnostic.rawFactCount}</div>
            </div>
            <div className="rounded-lg bg-white p-3 border">
              <div className="text-slate-500">Merged Facts</div>
              <div className="mt-1 text-lg font-bold">{diagnostic.mergedFactCount}</div>
            </div>
            <div className="rounded-lg bg-white p-3 border">
              <div className="text-slate-500">Contradictions</div>
              <div className="mt-1 text-lg font-bold">{contradictions.length}</div>
            </div>
          </div>
          <div className="space-y-2 text-xs">
            {diagnostic.chunks.map((c) => (
              <div
                key={c.index}
                className="flex items-center justify-between rounded bg-white px-3 py-2 border"
              >
                <span>
                  Chunk #{c.index + 1} · {c.text.length} chars
                </span>
                <span className="text-slate-500">
                  Overlap with prev: {c.overlapWithPrev} chars · Retries:{" "}
                  {diagnostic.rawResults[c.index]?.retries ?? 0}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Contradictions */}
      {contradictions.length > 0 && (
        <div className="mb-8 rounded-xl border border-red-200 bg-red-50 p-5">
          <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-red-900">
            <AlertTriangle className="h-4 w-4 text-red-600" />
            Contradictions Detected ({contradictions.length})
          </h2>
          <ul className="space-y-2 text-xs text-red-800">
            {contradictions.map((c, idx) => (
              <li key={idx} className="rounded bg-white/80 p-2.5 border border-red-100">
                <strong>{c.fact_key}:</strong> {c.description}
              </li>
            ))}
          </ul>
        </div>
      )}

      {createdProject && (
        <div className="mb-8 flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <span>
            Generated <strong>{createdProject.requirementsCount}</strong> requirements for{" "}
            <strong>{projectName}</strong>.
          </span>
          <Link
            to="/portal/$projectId"
            params={{ projectId: createdProject.projectId }}
            className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
          >
            Open Client Portal →
          </Link>
        </div>
      )}

      {/* Proposed Client Questions (Edit / Add / Remove before generating) */}
      {proposedQuestions.length > 0 && (
        <div className="mb-8 rounded-xl border bg-white p-6 shadow-xs">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Proposed Client Questions ({proposedQuestions.length})
              </h2>
              <p className="text-xs text-slate-500">
                Edit wording, add custom questions, or remove items before generating the portal.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                setProposedQuestions((prev) => [
                  ...prev,
                  {
                    id: `custom_${Date.now()}`,
                    title: "New custom question",
                    description: "",
                    module: "core",
                    type: "info",
                    gate: "access_compliance",
                    fields: [{ key: "answer", label: "Your Answer", inputType: "text" }],
                  },
                ])
              }
              className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5" /> Add Question
            </button>
          </div>
          <div className="space-y-3">
            {proposedQuestions.map((q, idx) => (
              <div key={q.id} className="rounded-lg border p-3 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <input
                    type="text"
                    value={q.title}
                    onChange={(e) =>
                      setProposedQuestions((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, title: e.target.value } : item,
                        ),
                      )
                    }
                    className="w-full rounded border px-2 py-1 font-medium text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => setProposedQuestions((prev) => prev.filter((_, i) => i !== idx))}
                    className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    title="Remove question"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                  <span className="rounded bg-slate-100 px-1.5 py-0.5">{q.module}</span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5">{q.type}</span>
                  <span>Fields:</span>
                  {q.fields?.map((f) => (
                    <span key={f.key} className="rounded bg-blue-50 px-1.5 py-0.5 text-blue-700">
                      {f.label}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Admin AI Chat Assistant */}
      {(facts.length > 0 || proposedQuestions.length > 0) && (
        <div className="mb-8 rounded-xl border bg-white p-6 shadow-xs">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
            <MessageSquare className="h-4 w-4 text-slate-600" />
            Admin AI Assistant (Add, Edit, or Research Questions)
          </h2>
          {chatMessages.length > 0 && (
            <div className="mb-3 max-h-48 space-y-2 overflow-y-auto rounded-lg bg-slate-50 p-3 text-xs">
              {chatMessages.map((m, i) => (
                <div
                  key={i}
                  className={m.role === "admin" ? "font-medium text-slate-900" : "text-slate-700"}
                >
                  <strong>{m.role === "admin" ? "You:" : "AI:"}</strong> {m.text}
                </div>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleAdminChat()}
              placeholder="e.g. Add a question asking for their Mindbody Studio ID and staff access..."
              className="flex-1 rounded-lg border px-3 py-2 text-xs"
            />
            <button
              type="button"
              onClick={handleAdminChat}
              disabled={chatLoading}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {chatLoading ? "Thinking..." : "Ask AI"}
            </button>
          </div>
        </div>
      )}

      {/* Proposed Facts */}
      {facts.length > 0 && (
        <div className="rounded-xl border bg-white p-6 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Proposed Facts ({confirmedCount}/{facts.length} confirmed)
              </h2>
              {modulesDetected.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {modulesDetected.map((m) => (
                    <span
                      key={m}
                      className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700"
                    >
                      {m}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFacts((prev) => prev.map((f) => ({ ...f, confirmed: true })))}
                className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
              >
                Confirm All
              </button>
              <button
                type="button"
                onClick={handleGenerateChecklist}
                disabled={savingProject || confirmedCount === 0}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {savingProject ? "Generating..." : "Generate Onboarding Checklist"}
              </button>
            </div>
          </div>

          <div className="divide-y">
            {facts.map((fact, idx) => (
              <div
                key={`${fact.key}-${idx}`}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <code className="text-xs font-semibold text-slate-800">{fact.key}</code>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                        fact.confidence === "high"
                          ? "bg-emerald-50 text-emerald-700"
                          : fact.confidence === "medium"
                            ? "bg-amber-50 text-amber-700"
                            : "bg-red-50 text-red-700"
                      }`}
                    >
                      {fact.confidence}
                    </span>
                    <span className="text-[11px] text-slate-400">source: {fact.source}</span>
                  </div>
                  <input
                    type="text"
                    value={fact.value}
                    onChange={(e) => updateFactValue(idx, e.target.value)}
                    className="mt-1 w-full rounded border px-2 py-1 text-xs text-slate-800"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => toggleFactConfirm(idx)}
                  className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium ${
                    fact.confirmed
                      ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {fact.confirmed ? "Confirmed" : "Confirm"}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </main>
  );
}
