import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { CheckCircle2, XCircle, ShieldAlert, ExternalLink } from "lucide-react";
import { getAdminBoardDataFn, verifyRequirementFn } from "@/server/checks";

export const Route = createFileRoute("/board")({
  component: AdminBlockerBoardPage,
});

interface BoardProject {
  id: string;
  name: string;
  current_gate: string;
  status: string;
}

interface BoardRequirement {
  id: string;
  project_id: string;
  title: string;
  module: string;
  owner: "client" | "internal";
  gate: string;
  blocks: string | null;
  status: string;
}

function AdminBlockerBoardPage() {
  const [projects, setProjects] = useState<BoardProject[]>([]);
  const [requirements, setRequirements] = useState<BoardRequirement[]>([]);
  const [loading, setLoading] = useState(true);

  async function loadBoard() {
    setLoading(true);
    try {
      const data = await getAdminBoardDataFn();
      setProjects(data.projects as BoardProject[]);
      setRequirements(data.requirements as BoardRequirement[]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadBoard();
  }, []);

  async function handleAction(
    reqId: string,
    projectId: string,
    action: "verify" | "reject" | "waive",
  ) {
    let reason: string | undefined;
    if (action === "reject") {
      reason = window.prompt("Plain-language reason for rejection:") ?? undefined;
      if (!reason) return;
    } else if (action === "waive") {
      reason = window.prompt("Reason for waiving (logged with Mahad):") ?? undefined;
      if (!reason) return;
    }

    await verifyRequirementFn({
      data: { requirementId: reqId, projectId, action, reason },
    });
    await loadBoard();
  }

  if (loading) {
    return (
      <main className="mx-auto max-w-6xl px-6 py-12 text-sm text-slate-500">
        Loading blocker board...
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <div className="mb-8 flex items-center justify-between border-b pb-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Admin · Phase 4
          </p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">
            Blocker &amp; Verification Board
          </h1>
        </div>
        <Link
          to="/admin"
          className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800"
        >
          + New Extraction
        </Link>
      </div>

      {projects.length === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center text-sm text-slate-500">
          No projects yet. Run an extraction in{" "}
          <Link to="/admin" className="underline">
            /admin
          </Link>{" "}
          first.
        </div>
      ) : (
        <div className="space-y-8">
          {projects.map((proj) => {
            const projReqs = requirements.filter((r) => r.project_id === proj.id);
            const openReqs = projReqs.filter(
              (r) => r.status !== "verified" && r.status !== "waived",
            );
            return (
              <section key={proj.id} className="rounded-xl border bg-white p-6 shadow-xs">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b pb-3">
                  <div>
                    <h2 className="text-lg font-semibold text-slate-900">{proj.name}</h2>
                    <p className="text-xs text-slate-500">
                      Current Gate: <strong>{proj.current_gate}</strong> · {openReqs.length} open
                    </p>
                  </div>
                  <Link
                    to="/portal/$projectId"
                    params={{ projectId: proj.id }}
                    className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Client Portal <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                </div>

                <div className="divide-y">
                  {openReqs.slice(0, 10).map((req) => (
                    <div
                      key={req.id}
                      className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="text-xs">
                        <span className="font-medium text-slate-900">{req.title}</span>
                        <div className="mt-0.5 flex items-center gap-2 text-slate-500">
                          <span>gate: {req.gate}</span>
                          <span>· owner: {req.owner}</span>
                          <span>· status: {req.status}</span>
                          {req.blocks && (
                            <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                              blocks: {req.blocks}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleAction(req.id, proj.id, "verify")}
                          className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Verify
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAction(req.id, proj.id, "reject")}
                          className="inline-flex items-center gap-1 rounded bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100"
                        >
                          <XCircle className="h-3.5 w-3.5" /> Reject
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAction(req.id, proj.id, "waive")}
                          className="inline-flex items-center gap-1 rounded bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200"
                        >
                          <ShieldAlert className="h-3.5 w-3.5" /> Waive
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </main>
  );
}
