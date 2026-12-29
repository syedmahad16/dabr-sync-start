import { Link, useRouterState } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import {
  ClipboardCheck,
  Gauge,
  Inbox,
  KeyRound,
  Layers,
  LayoutDashboard,
  Mail,
  Menu,
  Mic,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { SignOutButton } from "@/components/app/sign-out-button";
import { cn } from "@/lib/utils";

const NAV = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { to: "/clients", label: "Clients", icon: Users, exact: false },
  { to: "/tickets", label: "Requests", icon: Inbox, exact: false },
  { to: "/admin", label: "New onboarding", icon: Sparkles, exact: false },
  { to: "/board", label: "Review queue", icon: ClipboardCheck, exact: false },
  { to: "/tiers", label: "Tiers", icon: Layers, exact: false },
  { to: "/voices", label: "Voices", icon: Mic, exact: false },
  { to: "/guides", label: "Access guides", icon: KeyRound, exact: false },
  { to: "/email", label: "Email", icon: Mail, exact: false },
  { to: "/usage", label: "AI usage", icon: Gauge, exact: false },
] as const;

/**
 * The DABR wordmark from withdabr.com. To host it with the app instead, save
 * the PNG as public/dabr-logo.png and point DABR_LOGO_URL at "/dabr-logo.png".
 */
const DABR_LOGO_URL =
  "https://vibe.filesafe.space/1788470744839044767/attachments/9aa9a05f-0b38-463e-ba11-14625e64a717.png";

export function BrandMark({ className }: { className?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      {failed ? (
        <span className="text-2xl font-bold tracking-tight text-primary">dabr</span>
      ) : (
        <img
          src={DABR_LOGO_URL}
          alt="DABR"
          width={84}
          height={29}
          className="h-[26px] w-auto"
          onError={() => setFailed(true)}
        />
      )}
      <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-medium text-primary">
        Onboarding
      </span>
    </div>
  );
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <nav className="flex flex-col gap-1">
      {NAV.map((item) => {
        // A project page belongs to the dashboard's project list.
        const active = item.exact
          ? pathname === item.to || (item.to === "/" && pathname.startsWith("/projects"))
          : pathname.startsWith(item.to);
        const Icon = item.icon;
        return (
          <Link
            key={item.to}
            to={item.to}
            onClick={onNavigate}
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              active
                ? "bg-sidebar-accent text-primary"
                : "text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
            )}
          >
            <Icon className="h-4 w-4" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="min-h-screen lg:pl-60">
      {/* Desktop sidebar */}
      <aside className="no-print fixed inset-y-0 left-0 hidden w-60 flex-col border-r border-sidebar-border bg-sidebar px-4 py-5 text-sidebar-foreground lg:flex">
        <BrandMark className="px-2" />
        <div className="mt-8">
          <NavLinks />
        </div>
        <div className="mt-auto rounded-2xl bg-brand-soft px-4 py-3.5 text-xs text-sidebar-muted">
          AI proposes. <span className="font-accent text-sm">You confirm.</span>
          <br />
          Rules decide what&apos;s required.
        </div>
        <SignOutButton className="mt-3 justify-start text-sidebar-muted" />
      </aside>

      {/* Mobile top bar */}
      <header className="no-print sticky top-0 z-30 flex items-center justify-between border-b bg-sidebar px-4 py-3 text-sidebar-foreground lg:hidden">
        <BrandMark />
        <button
          type="button"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((o) => !o)}
          className="rounded-md p-2 hover:bg-sidebar-accent"
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </header>
      {open && (
        <div className="no-print border-b bg-sidebar px-4 pb-4 lg:hidden">
          <NavLinks onNavigate={() => setOpen(false)} />
          <SignOutButton className="mt-1 text-sidebar-muted" />
        </div>
      )}

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">{children}</main>
    </div>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <p className="text-sm font-medium text-muted-foreground">{eyebrow}</p>}
        <h1 className="mt-1 text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
        {description && (
          <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
