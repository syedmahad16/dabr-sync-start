import { createFileRoute } from "@tanstack/react-router";

const GROQ_MODELS_URL = "https://api.groq.com/openai/v1/models";
const SLOW_DELAY_MS = 90_000;

function sleep(ms: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const slow = url.searchParams.get("slow") === "1";
        const startedAt = Date.now();

        // Server-only secret: report presence, never the value.
        const secret = process.env["TEST_SECRET"];
        const testSecretSet = typeof secret === "string" && secret.length > 0;

        let groqStatus: number | null = null;
        let groqOk = false;
        let groqError: string | null = null;
        try {
          const response = await fetch(GROQ_MODELS_URL, {
            method: "GET",
            headers: { accept: "application/json" },
          });
          groqStatus = response.status;
          groqOk = response.ok;
        } catch (error) {
          groqError = error instanceof Error ? error.message : String(error);
        }

        if (slow) await sleep(SLOW_DELAY_MS);

        return Response.json(
          {
            ok: true,
            testSecretSet,
            outbound: {
              url: GROQ_MODELS_URL,
              status: groqStatus,
              ok: groqOk,
              error: groqError,
            },
            slow,
            slowDelayMs: slow ? SLOW_DELAY_MS : 0,
            elapsedMs: Date.now() - startedAt,
            runtime: {
              node: typeof process !== "undefined" ? (process.version ?? null) : null,
              platform: typeof process !== "undefined" ? (process.platform ?? null) : null,
            },
          },
          { headers: { "cache-control": "no-store" } },
        );
      },
      // Body-size probe: POST any payload and get its byte length back.
      POST: async ({ request }) => {
        const body = await request.text();
        return Response.json(
          {
            ok: true,
            receivedBytes: new TextEncoder().encode(body).byteLength,
            contentType: request.headers.get("content-type"),
          },
          { headers: { "cache-control": "no-store" } },
        );
      },
    },
  },
});
