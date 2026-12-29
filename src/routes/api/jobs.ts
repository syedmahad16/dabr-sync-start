import { createFileRoute } from "@tanstack/react-router";

/** Called every 5 minutes by the database (see migration 015). Refuses anyone else. */
export const Route = createFileRoute("/api/jobs")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { isJobCall, runJobs } = await import("@/server/jobs");
        if (!(await isJobCall(request.headers.get("authorization"))))
          return new Response("Not found", { status: 404 });
        return Response.json(await runJobs(), { headers: { "cache-control": "no-store" } });
      },
    },
  },
});
