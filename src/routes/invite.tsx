import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { AuthCard, FormError } from "@/components/app/auth-card";
import { PasswordForm } from "@/components/app/password-form";
import { Button } from "@/components/ui/button";
import { acceptInviteFn, acceptInviteSignedInFn, getInviteFn, getMeFn } from "@/functions/auth";

export const Route = createFileRoute("/invite")({
  validateSearch: (s: Record<string, unknown>) => ({ token: String(s.token ?? "") }),
  loaderDeps: ({ search }) => ({ token: search.token }),
  loader: async ({ deps }) => {
    const [invite, me] = await Promise.all([getInviteFn({ data: deps.token }), getMeFn()]);
    return { invite, me };
  },
  // Keeps the one-time link out of requests to other sites.
  head: () => ({ meta: [{ name: "referrer", content: "no-referrer" }] }),
  component: InvitePage,
});

const GONE = {
  used: ["This invite was already used", "Sign in with the password you chose."],
  expired: ["This invite has expired", "Please ask DABR to send you a new one."],
  invalid: [
    "This invite doesn't work",
    "The link may be incomplete, cancelled or replaced by a newer one. Please ask DABR for a new one.",
  ],
} as const;

function InvitePage() {
  const { invite, me } = Route.useLoaderData();
  const { token } = Route.useSearch();
  const [hasAccount, setHasAccount] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const signIn = (
    <Button asChild variant="outline" className="w-full">
      <Link to="/login" search={{ next: `/invite?token=${encodeURIComponent(token)}` }}>
        Sign in
      </Link>
    </Button>
  );

  if (invite.state !== "valid") {
    const [title, text] = GONE[invite.state];
    return (
      <AuthCard title={title} description={text}>
        {invite.state === "used" && (
          <Button asChild className="w-full">
            <Link to="/login">Sign in</Link>
          </Button>
        )}
      </AuthCard>
    );
  }

  if (me) {
    return (
      <AuthCard
        title={`Join ${invite.clientName}`}
        description={`You're signed in as ${me.email}. This invite is for ${invite.email}.`}
      >
        <div className="space-y-3">
          {error && <FormError>{error}</FormError>}
          <Button
            className="w-full"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const res = await acceptInviteSignedInFn({ data: token });
                if (!res.error) return window.location.assign("/");
                setError(res.error);
              } catch {
                setError("Something went wrong. Please try again.");
              }
              setBusy(false);
            }}
          >
            Accept invite
          </Button>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Welcome to DABR"
      description={`Set up your login for ${invite.clientName}. You'll sign in with ${invite.email}.`}
    >
      <PasswordForm
        email={invite.email ?? undefined}
        submitLabel="Open my portal"
        onSubmit={async (password) => {
          const res = await acceptInviteFn({ data: { token, password } });
          if (!res.error) window.location.assign("/");
          setHasAccount(Boolean(res.hasAccount && res.error));
          return res.error;
        }}
      />
      {hasAccount && <div className="mt-3">{signIn}</div>}
    </AuthCard>
  );
}
