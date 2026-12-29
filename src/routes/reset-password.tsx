import { createFileRoute, Link } from "@tanstack/react-router";
import { AuthCard } from "@/components/app/auth-card";
import { PasswordForm } from "@/components/app/password-form";
import { resetPasswordFn } from "@/functions/auth";

export const Route = createFileRoute("/reset-password")({
  validateSearch: (s: Record<string, unknown>) => ({ token: String(s.token ?? "") }),
  head: () => ({ meta: [{ name: "referrer", content: "no-referrer" }] }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const { token } = Route.useSearch();
  return (
    <AuthCard title="Choose a new password">
      <PasswordForm
        submitLabel="Save and sign in"
        onSubmit={async (password) => {
          const res = await resetPasswordFn({ data: { token, password } });
          if (!res.error) window.location.assign("/");
          return res.error;
        }}
      />
      <Link
        to="/forgot-password"
        className="mt-4 block text-center text-sm text-primary hover:underline"
      >
        Need a new link?
      </Link>
    </AuthCard>
  );
}
