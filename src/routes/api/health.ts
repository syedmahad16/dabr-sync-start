import { createFileRoute } from "@tanstack/react-router";

/** Says the app is up, and nothing else: this address is open to everyone. */
export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: () => Response.json({ ok: true }, { headers: { "cache-control": "no-store" } }),
    },
  },
});
