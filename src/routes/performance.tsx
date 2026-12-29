import { createFileRoute, redirect } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ErrorBlock, LoadingBlock } from "@/components/app/bits";
import { ClientPicker, ClientShell } from "@/components/app/client-shell";
import { PerformanceView } from "@/components/app/performance-view";
import { getMyPerformanceFn } from "@/functions/performance";
import { chosenClient, clientPage, clientSearch } from "@/lib/page-access";

export const Route = createFileRoute("/performance")({
  validateSearch: clientSearch,
  beforeLoad: async (ctx) => {
    const { me } = await clientPage(ctx);
    if (!me.clients.some((c) => c.performance)) throw redirect({ to: "/home" });
    return { me };
  },
  component: PerformancePage,
});

function PerformancePage() {
  const { me: person } = Route.useRouteContext();
  // Only the businesses it is switched on for.
  const me = { ...person, clients: person.clients.filter((c) => c.performance) };
  const navigate = Route.useNavigate();
  const clientId = chosenClient(me, Route.useSearch().client);
  const [days, setDays] = useState<7 | 30>(30);
  const [place, setPlace] = useState<{ clientId: string; id: string | null } | null>(null);
  const locationId = place?.clientId === clientId ? place.id : null;
  const query = useQuery({
    queryKey: ["my-performance", clientId, days, locationId],
    queryFn: () => getMyPerformanceFn({ data: { clientId, days, locationId } }),
    placeholderData: keepPreviousData,
  });
  return (
    <ClientShell me={person}>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl font-semibold tracking-tight">Performance</h1>
        <ClientPicker
          me={me}
          clientId={clientId}
          onChange={(client) => navigate({ search: { client } })}
        />
      </div>
      {query.isLoading && <LoadingBlock />}
      {query.error && <ErrorBlock error={query.error} onRetry={() => query.refetch()} />}
      {query.data && !query.error && (
        <PerformanceView
          view={query.data}
          days={days}
          onDays={setDays}
          locationId={locationId}
          onLocation={(id) => setPlace({ clientId, id })}
        />
      )}
    </ClientShell>
  );
}
