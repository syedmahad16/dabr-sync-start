import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { FileCheck2, Printer } from "lucide-react";
import { getProjectPortalDataFn } from "@/server/projects";

export const Route = createFileRoute("/brief/$projectId")({
  component: BuildBriefPage,
});

function BuildBriefPage() {
  const { projectId } = Route.useParams();
  const [project, setProject] = useState<{ name: string; current_gate: string } | null>(null);
  const [requirements, setRequirements] = useState<
    Array<{ id: string; module: string; title: string; status: string; gate: string }>
  >([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getProjectPortalDataFn({ data: projectId })
      .then((res) => {
        setProject(res.project);
        setRequirements(res.requirements);
      })
      .finally(() => setLoading(false));
  }, [projectId]);

  if (loading) {
    return (
      <main className="mx-auto max-w-4xl px-6 py-12 text-sm text-slate-500">
        Generating build brief...
      </main>
    );
  }

  const verifiedReqs = requirements.filter((r) => r.status === "verified" || r.status === "waived");
  const modules = Array.from(new Set(requirements.map((r) => r.module)));

  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <div className="mb-8 flex items-center justify-between border-b pb-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Build Brief · Phase 6
          </p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">
            {project?.name ?? "Project"} — Build Brief
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Generated from verified facts &amp; requirements only · Current Gate:{" "}
            <strong>{project?.current_gate}</strong>
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 rounded-lg border bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <Printer className="h-4 w-4" /> Print / PDF
        </button>
      </div>

      <div className="space-y-6">
        <section className="rounded-xl border bg-white p-6">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
            <FileCheck2 className="h-4 w-4 text-emerald-600" />
            Modules Sold
          </h2>
          <div className="flex flex-wrap gap-2">
            {modules.map((m) => (
              <span
                key={m}
                className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-800"
              >
                {m}
              </span>
            ))}
          </div>
        </section>

        <section className="rounded-xl border bg-white p-6">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">
            Verified &amp; Waived Requirements ({verifiedReqs.length}/{requirements.length})
          </h2>
          {verifiedReqs.length === 0 ? (
            <p className="text-xs text-slate-500">
              No requirements verified yet. Verify items on the Blocker Board to populate this
              brief.
            </p>
          ) : (
            <ul className="divide-y text-xs">
              {verifiedReqs.map((r) => (
                <li key={r.id} className="flex items-center justify-between py-2">
                  <span className="font-medium text-slate-800">{r.title}</span>
                  <span className="rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                    {r.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
