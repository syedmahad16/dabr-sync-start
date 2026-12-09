import { createFileRoute, Link } from "@tanstack/react-router";
import { ShieldCheck, Sparkles, ClipboardCheck, ArrowRight } from "lucide-react";

export const Route = createFileRoute("/")({
  component: HomePage,
});

function HomePage() {
  return (
    <main className="mx-auto max-w-5xl px-6 py-12">
      <div className="mb-10 flex items-center justify-between border-b pb-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            DABR AI Automation Agency
          </p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-slate-900">
            Client Onboarding Platform
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            AI proposes. Mahad confirms. Rules decide what&apos;s required.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          Phase 1 Ready
        </span>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        <div className="rounded-xl border bg-white p-6 shadow-xs">
          <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
            <Sparkles className="h-5 w-5" />
          </div>
          <h2 className="font-semibold text-slate-900">1. Extract &amp; Confirm</h2>
          <p className="mt-1 text-sm text-slate-600">
            Upload Scope of Work, pre-existing Q&amp;A, and optional Fathom transcript.
          </p>
        </div>

        <div className="rounded-xl border bg-white p-6 shadow-xs">
          <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
            <ClipboardCheck className="h-5 w-5" />
          </div>
          <h2 className="font-semibold text-slate-900">2. Rulebook Engine</h2>
          <p className="mt-1 text-sm text-slate-600">
            133 facts, 45 requirement templates, and 7 modules evaluated idempotently.
          </p>
        </div>

        <div className="rounded-xl border bg-white p-6 shadow-xs">
          <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <h2 className="font-semibold text-slate-900">3. Verify &amp; Gate</h2>
          <p className="mt-1 text-sm text-slate-600">
            13 automated &amp; manual checks across 5 feature-scoped gates.
          </p>
        </div>
      </div>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-slate-50 p-6">
        <div>
          <h3 className="font-medium text-slate-900">Ready to onboard a client</h3>
          <p className="mt-1 text-sm text-slate-600">
            Start by extracting a Scope of Work in Admin, or review open blockers on the Board.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            to="/admin"
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            New Extraction <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            to="/board"
            className="inline-flex items-center gap-1.5 rounded-lg border bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Blocker Board
          </Link>
        </div>
      </div>
    </main>
  );
}
