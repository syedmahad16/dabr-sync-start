import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { BrandMark } from "@/components/app/app-shell";
import { SignOutButton } from "@/components/app/sign-out-button";
import type { Me } from "@/functions/auth";

const linkClass =
  "rounded-lg px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground";
const activeProps = { className: "bg-brand-soft text-primary" };

/**
 * The client's layout. Requests, Business details and Performance join the
 * menu when they're built. Staff see it too when they open a client's portal.
 */
export function ClientShell({ me, children }: { me: Me; children: ReactNode }) {
  const staff = me.role === "staff";
  return (
    <div className="min-h-screen">
      <header className="border-b bg-card/80 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
          <BrandMark />
          <nav className="flex flex-wrap items-center gap-1" aria-label="Main">
            {staff ? (
              <Link to="/" className={linkClass}>
                Back to staff view
              </Link>
            ) : (
              <>
                <Link to="/home" className={linkClass} activeProps={activeProps}>
                  Home
                </Link>
                {me.projects.length === 1 && (
                  <Link
                    to="/portal/$projectId"
                    params={{ projectId: me.projects[0].id }}
                    className={linkClass}
                    activeProps={activeProps}
                  >
                    Onboarding
                  </Link>
                )}
                <SignOutButton />
              </>
            )}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">{children}</main>
    </div>
  );
}
