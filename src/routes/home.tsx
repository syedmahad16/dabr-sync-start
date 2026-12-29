import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Check, ExternalLink } from "lucide-react";
import { ErrorBlock, LoadingBlock } from "@/components/app/bits";
import { ClientShell } from "@/components/app/client-shell";
import { CompletionBar } from "@/components/app/progress-bar";
import { Button } from "@/components/ui/button";
import { getProjectPortalDataFn } from "@/functions/projects";
import { signedInPage } from "@/lib/page-access";
import {
  actionFor,
  awaitingOurDraft,
  isOpenStep,
  portalProgress,
  stepsToDo,
} from "@/lib/portal-progress";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/home")({
  beforeLoad: async (ctx) => {
    const { me } = await signedInPage(ctx);
    if (me.role === "staff") throw redirect({ to: "/" });
    return { me };
  },
  component: ClientHomePage,
});

function ClientHomePage() {
  const { me } = Route.useRouteContext();
  return (
    <ClientShell me={me}>
      {me.projects.length === 0 ? (
        <>
          <h1 className="text-3xl font-semibold tracking-tight">Welcome</h1>
          <p className="mt-2 max-w-md text-muted-foreground">
            There&apos;s nothing open for {me.email} right now. If you expected to see something
            here, please contact DABR.
          </p>
        </>
      ) : (
        <div className="space-y-10">
          {me.projects.map((p) => (
            <Welcome key={p.id} projectId={p.id} name={p.name} />
          ))}
        </div>
      )}
    </ClientShell>
  );
}

const TIMELINE = [
  { title: "You fill in your steps", text: "Stop any time. Your answers are saved as you type." },
  {
    title: "We check them",
    text: "If something needs a change, it comes back to you with a note.",
  },
  { title: "We build", text: "You approve what we made before anything goes live." },
  { title: "You go live", text: "We switch it on and stay with you." },
];

function Welcome({ projectId, name }: { projectId: string; name: string }) {
  const query = useQuery({
    queryKey: ["portal", projectId],
    queryFn: () => getProjectPortalDataFn({ data: projectId }),
  });
  if (query.isLoading) return <LoadingBlock label="Loading your steps…" />;
  if (query.error) return <ErrorBlock error={query.error} onRetry={() => query.refetch()} />;
  const data = query.data;
  if (!data?.project) return null;

  const steps = data.requirements;
  const progress = portalProgress(steps);
  const todo = stepsToDo(steps);
  const waitingForUs = steps.some((r) => isOpenStep(r) && awaitingOurDraft(r));
  const stage = todo.length
    ? 0
    : progress.sent
      ? 1
      : waitingForUs || !data.features.every((f) => f.ready)
        ? 2
        : 3;

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Welcome, {name}</h1>
        <p className="mt-2 max-w-xl text-muted-foreground">
          This is where we set everything up together.
          <br />
          {todo.length
            ? "Do one step at a time. We'll take care of the rest."
            : "There's nothing for you to do right now. We'll let you know when there is."}
        </p>
      </div>

      <div className="rounded-2xl border bg-card p-6 shadow-card">
        <CompletionBar progress={progress} />
        {todo.length > 0 && (
          <div className="mt-6 border-t pt-5">
            <p className="text-sm text-muted-foreground">Next</p>
            <p className="text-lg font-semibold">{actionFor(todo[0])}</p>
            <Button asChild size="lg" className="mt-4">
              <Link to="/portal/$projectId" params={{ projectId }}>
                {progress.sent + progress.confirmed ? "Continue" : "Start"} <ArrowRight />
              </Link>
            </Button>
            {todo.length > 1 && (
              <div className="mt-5 text-sm">
                <p className="font-medium">After that</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
                  {todo.slice(1, 5).map((r) => (
                    <li key={r.id}>{actionFor(r)}</li>
                  ))}
                  {todo.length > 5 && <li>and {todo.length - 5} more</li>}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>

      {data.paymentUrl && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-5 shadow-card">
          <div>
            <p className="font-semibold">Payment details</p>
            <p className="text-sm text-muted-foreground">
              Opens our secure payment page. Please never type card details in this portal.
            </p>
          </div>
          <Button asChild variant="outline">
            <a href={data.paymentUrl} target="_blank" rel="noopener noreferrer">
              Open payment page <ExternalLink />
            </a>
          </Button>
        </div>
      )}

      <div>
        <h2 className="text-sm font-semibold">What happens next</h2>
        <ol className="mt-3 grid gap-3 sm:grid-cols-4">
          {TIMELINE.map((t, i) => (
            <li
              key={t.title}
              aria-current={i === stage ? "step" : undefined}
              className={cn(
                "rounded-xl border p-4 text-sm",
                i === stage ? "border-primary bg-brand-soft" : "bg-card",
              )}
            >
              <span
                className={cn(
                  "mb-2 flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold",
                  i < stage
                    ? "bg-success text-white"
                    : i === stage
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-muted-foreground",
                )}
              >
                {i < stage ? <Check className="h-3.5 w-3.5" /> : i + 1}
              </span>
              <div className="font-medium">{t.title}</div>
              <p className="mt-0.5 text-muted-foreground">{t.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
