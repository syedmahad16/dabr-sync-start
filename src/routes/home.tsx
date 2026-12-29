import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { ClientShell } from "@/components/app/client-shell";
import { signedInPage } from "@/lib/page-access";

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
      <h1 className="text-3xl font-semibold tracking-tight">Welcome</h1>
      {me.projects.length === 0 ? (
        <p className="mt-2 max-w-md text-muted-foreground">
          There&apos;s nothing open for {me.email} right now. If you expected to see something here,
          please contact DABR.
        </p>
      ) : (
        <>
          <p className="mt-2 text-muted-foreground">
            Pick up where you left off. We&apos;ll show you one step at a time.
          </p>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {me.projects.map((p) => (
              <li key={p.id}>
                <Link
                  to="/portal/$projectId"
                  params={{ projectId: p.id }}
                  className="flex items-center justify-between gap-3 rounded-xl border bg-card p-5 shadow-card transition-colors hover:border-primary/40"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{p.name}</span>
                    <span className="text-sm text-muted-foreground">Continue onboarding</span>
                  </span>
                  <ArrowRight className="h-5 w-5 shrink-0 text-primary" />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </ClientShell>
  );
}
