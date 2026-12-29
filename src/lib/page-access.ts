import { notFound, redirect } from "@tanstack/react-router";
import { getMeFn } from "@/functions/auth";

/**
 * Sends people to the right place before a page loads. This is only for a
 * smooth experience: the real protection is in the server functions.
 */
export async function staffPage({ location }: { location: { href: string } }) {
  const me = await getMeFn();
  if (!me) throw redirect({ to: "/login", search: { next: location.href } });
  if (me.role !== "staff") {
    if (location.href === "/") throw redirect({ to: "/home" });
    throw notFound();
  }
  return { me };
}

export async function signedInPage({ location }: { location: { href: string } }) {
  const me = await getMeFn();
  if (!me) throw redirect({ to: "/login", search: { next: location.href } });
  return { me };
}

/** Only ever a page in this app, never another website. */
export function safeNext(next: unknown): string {
  if (typeof next !== "string" || !next.startsWith("/")) return "/";
  try {
    const url = new URL(next, "http://app.invalid");
    return url.origin === "http://app.invalid" ? url.pathname + url.search + url.hash : "/";
  } catch {
    return "/";
  }
}
