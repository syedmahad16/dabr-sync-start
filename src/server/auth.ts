import { createServerClient } from "@supabase/ssr";
import {
  getCookies,
  getRequestProtocol,
  setCookie,
  setResponseHeader,
} from "@tanstack/react-start/server";
import { z } from "zod";
import { getEnv, normalizeSupabaseUrl } from "@/server/db";

/**
 * Sign-in runs on the server only. The session lives in httpOnly cookies, so
 * scripts in the browser can't read it, and no key is sent to the browser.
 */
export function getAuthClient() {
  const env = getEnv();
  const url = env.DABR_SUPABASE_URL || env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  const key = env.DABR_SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error("Sign-in isn't set up yet (DABR_SUPABASE_URL and DABR_SUPABASE_ANON_KEY).");
  }
  return createServerClient(normalizeSupabaseUrl(url), key.trim(), {
    cookieOptions: {
      httpOnly: true,
      sameSite: "lax",
      secure: getRequestProtocol({ xForwardedProto: true }) === "https",
      path: "/",
    },
    cookies: {
      getAll: () => Object.entries(getCookies()).map(([name, value]) => ({ name, value })),
      setAll: (cookies, headers) => {
        for (const c of cookies) setCookie(c.name, c.value, c.options);
        // A cached response could hand one person's session to another.
        for (const [k, v] of Object.entries(headers ?? {})) setResponseHeader(k as never, v);
      },
    },
  });
}

export interface SignedInUser {
  id: string;
  email: string;
}

/** The signed-in user, verified (never read from the cookie alone), or null. */
export async function getSignedInUser(): Promise<SignedInUser | null> {
  const { data, error } = await getAuthClient().auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  return { id: data.claims.sub, email: String(data.claims.email ?? "") };
}

export class NotSignedInError extends Error {
  constructor() {
    super("Please sign in.");
  }
}

export async function requireUser(): Promise<SignedInUser> {
  const user = await getSignedInUser();
  if (!user) throw new NotSignedInError();
  return user;
}

const signInSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter your email address."),
  password: z.string().min(1, "Enter your password.").max(200),
});

export type SignInInput = z.input<typeof signInSchema>;

export async function signInFn(input: { data: SignInInput }): Promise<{ error: string | null }> {
  const parsed = signInSchema.safeParse(input.data);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { error } = await getAuthClient().auth.signInWithPassword(parsed.data);
  if (!error) return { error: null };
  if (error.status === 429) return { error: "Too many tries. Wait a few minutes and try again." };
  if (error.status === 400) return { error: "That email and password don't match." };
  console.error("[auth] sign-in failed", error.status, error.code);
  return { error: "Sign-in isn't working right now. Please try again shortly." };
}

export async function signOutFn() {
  await getAuthClient().auth.signOut({ scope: "local" });
  return { ok: true };
}
