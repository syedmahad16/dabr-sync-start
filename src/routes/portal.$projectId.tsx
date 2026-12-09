import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { CheckCircle2, Clock, ArrowRight, ShieldCheck, AlertCircle } from "lucide-react";
import { getProjectPortalDataFn, submitRequirementFn } from "@/server/projects";

export const Route = createFileRoute("/portal/$projectId")({
  component: ClientPortalPage,
});

interface PortalRequirement {
  id: string;
  template_key: string;
  module: string;
  title: string;
  type: "info" | "file" | "access" | "decision" | "verification" | "approval" | "external_wait";
  owner: "client" | "internal";
  gate: string;
  blocks: string | null;
  status: "not_started" | "requested" | "submitted" | "verified" | "rejected" | "waived";
  rejection_reason: string | null;
}

function ClientPortalPage() {
  const { projectId } = Route.useParams();
  const [loading, setLoading] = useState(true);
  const [project, setProject] = useState<{ name: string; current_gate: string } | null>(null);
  const [requirements, setRequirements] = useState<PortalRequirement[]>([]);
  const [answer, setAnswer] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function loadPortal() {
    setLoading(true);
    try {
      const data = await getProjectPortalDataFn({ data: projectId });
      setProject(data.project);
      setRequirements(data.requirements as PortalRequirement[]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPortal();
  }, [projectId]);

  const clientPending = requirements.filter(
    (r) =>
      r.owner === "client" &&
      (r.status === "requested" || r.status === "not_started" || r.status === "rejected"),
  );
  const nextReq = clientPending[0] ?? null;
  const verifiedCount = requirements.filter(
    (r) => r.status === "verified" || r.status === "waived",
  ).length;

  async function handleSubmit() {
    if (!nextReq) return;
    setSubmitting(true);
    try {
      const kind =
        nextReq.type === "access"
          ? "access_grant"
          : nextReq.type === "approval"
            ? "approval"
            : nextReq.type === "file"
              ? "file"
              : "text";

      await submitRequirementFn({
        data: {
          requirementId: nextReq.id,
          projectId,
          kind,
          value: answer || "Confirmed by client",
        },
      });
      setAnswer("");
      await loadPortal();
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <main className="mx-auto max-w-2xl px-6 py-16 text-center text-sm text-slate-500">
        Loading your onboarding portal...
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-2xl px-6 py-12">
      <div className="mb-8 border-b pb-5">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          DABR Client Onboarding
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">
          {project?.name ?? "Your Project"}
        </h1>
        <div className="mt-3 flex items-center justify-between text-xs text-slate-600">
          <span>
            Progress: {verifiedCount} of {requirements.length} verified
          </span>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-700">
            Stage: {project?.current_gate?.replace("_", " ")}
          </span>
        </div>
        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full bg-emerald-600 transition-all"
            style={{
              width: `${requirements.length ? Math.round((verifiedCount / requirements.length) * 100) : 0}%`,
            }}
          />
        </div>
      </div>

      {nextReq ? (
        <div className="rounded-2xl border bg-white p-6 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700">
              Next Action ({clientPending.length} remaining for you)
            </span>
            {nextReq.blocks && (
              <span className="text-xs text-slate-500">
                Unblocks: <strong className="uppercase">{nextReq.blocks}</strong>
              </span>
            )}
          </div>

          <h2 className="text-lg font-semibold text-slate-900">{nextReq.title}</h2>

          {nextReq.status === "rejected" && nextReq.rejection_reason && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <div>
                <strong>Needs attention:</strong> {nextReq.rejection_reason}
              </div>
            </div>
          )}

          <div className="mt-5">
            {nextReq.type === "access" ? (
              <p className="mb-3 text-xs text-slate-600">
                Please grant delegated access (never share passwords). Once done, click below so
                Mahad can verify login.
              </p>
            ) : nextReq.type === "approval" ? (
              <p className="mb-3 text-xs text-slate-600">
                Please review and confirm your approval below.
              </p>
            ) : (
              <textarea
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                rows={4}
                placeholder="Enter details, URLs, or notes..."
                className="mb-4 w-full rounded-lg border p-3 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-400"
              />
            )}

            <button
              type="button"
              onClick={handleSubmit}
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {nextReq.type === "access"
                ? "I Have Granted Access"
                : nextReq.type === "approval"
                  ? "Approve & Continue"
                  : "Submit & Continue"}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-8 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
          <h2 className="mt-3 text-lg font-semibold text-emerald-900">
            You&apos;re all caught up!
          </h2>
          <p className="mt-1 text-sm text-emerald-700">
            Waiting on Mahad / third-party verification. We&apos;ll notify you the moment the next
            step is ready.
          </p>
        </div>
      )}

      <div className="mt-8 flex items-center justify-center gap-6 text-xs text-slate-500">
        <span className="inline-flex items-center gap-1">
          <ShieldCheck className="h-4 w-4" /> Verified by DABR
        </span>
        <span className="inline-flex items-center gap-1">
          <Clock className="h-4 w-4" /> One step at a time
        </span>
      </div>
    </main>
  );
}
