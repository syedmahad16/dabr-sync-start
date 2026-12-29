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

/** Pages for a client's own people. Staff have their own versions. */
export async function clientPage(ctx: { location: { href: string } }) {
  const { me } = await signedInPage(ctx);
  if (me.role === "staff") throw redirect({ to: "/tickets" });
  if (me.clients.length === 0) throw redirect({ to: "/home" });
  return { me };
}

export const clientSearch = (s: Record<string, unknown>): { client?: string } =>
  typeof s.client === "string" ? { client: s.client } : {};

/** The chosen business, or the first one. The server checks it again. */
export const chosenClient = (me: { clients: Array<{ id: string }> }, wanted?: string): string =>
  (me.clients.find((c) => c.id === wanted) ?? me.clients[0]).id;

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
