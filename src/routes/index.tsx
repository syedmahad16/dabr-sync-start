import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Onboarding v2" },
      { name: "description", content: "Onboarding v2 — a blank project ready to build on." },
      { property: "og:title", content: "Onboarding v2" },
      { property: "og:description", content: "Onboarding v2 — a blank project ready to build on." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

function Index() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div className="text-center">
        <h1 className="text-4xl font-semibold tracking-tight text-foreground">Onboarding v2</h1>
        <p className="mt-3 text-sm text-muted-foreground">A blank project. Ready when you are.</p>
      </div>
    </div>
  );
}
