import { createServerClient } from "@supabase/ssr";
import {
  getCookies,
  getRequestProtocol,
  setCookie,
  setResponseHeader,
} from "@tanstack/react-start/server";
import { z } from "zod";
import {
  getEnv,
  getServiceSupabase,
  NOT_AVAILABLE_MESSAGE,
  normalizeSupabaseUrl,
} from "@/server/db";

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

export interface Me {
  email: string;
  name: string;
  /** none: signed in, but not staff and not (or no longer) a client's member. */
  role: "staff" | "client" | "none";
  projects: Array<{ id: string; name: string }>;
  /** The businesses a client member belongs to. Empty for staff. */
  clients: Array<{ id: string; name: string; performance: boolean }>;
}

async function staffName(userId: string): Promise<string | null> {
  const { data, error } = await getServiceSupabase()
    .from("staff")
    .select("name")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return data ? String(data.name) : null;
}

/** Looked up on every call, so removing someone takes effect on their next action. */
async function memberClientIds(userId: string): Promise<string[]> {
  const { data, error } = await getServiceSupabase()
    .from("client_members")
    .select("client_id")
    .eq("user_id", userId)
    .eq("status", "active");
  if (error) throw error;
  return (data ?? []).map((r) => String(r.client_id));
}

export async function getMe(): Promise<Me | null> {
  const user = await getSignedInUser();
  if (!user) return null;
  const staff = await staffName(user.id);
  if (staff) return { email: user.email, name: staff, role: "staff", projects: [], clients: [] };
  const clientIds = await memberClientIds(user.id);
  if (clientIds.length === 0)
    return { email: user.email, name: "", role: "none", projects: [], clients: [] };
  const supabase = getServiceSupabase();
  const [projects, clients] = await Promise.all([
    supabase
      .from("projects")
      .select("id, name")
      .in("client_id", clientIds)
      .is("archived_at", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("clients")
      .select("id, name, performance_visible")
      .in("id", clientIds)
      .order("name"),
  ]);
  if (projects.error) throw projects.error;
  if (clients.error) throw clients.error;
  return {
    email: user.email,
    name: "",
    role: "client",
    projects: projects.data.map((p) => ({ id: String(p.id), name: String(p.name) })),
    clients: clients.data.map((c) => ({
      id: String(c.id),
      name: String(c.name),
      performance: Boolean(c.performance_visible),
    })),
  };
}

export async function requireStaff(): Promise<{ id: string; name: string }> {
  const user = await requireUser();
  const name = await staffName(user.id);
  // Same words as for anything that doesn't exist: no hint of what is there.
  if (!name) throw new Error(NOT_AVAILABLE_MESSAGE);
  return { id: user.id, name };
}

/** Staff, or an active member of the client this project belongs to. */
export async function requireProjectAccess(projectId: unknown): Promise<SignedInUser> {
  const user = await requireUser();
  const id = z.string().uuid(NOT_AVAILABLE_MESSAGE).safeParse(projectId);
  if (!id.success) throw new Error(NOT_AVAILABLE_MESSAGE);
  if (await staffName(user.id)) return user;
  const { data, error } = await getServiceSupabase()
    .from("projects")
    .select("client_id")
    .eq("id", id.data)
    .maybeSingle();
  if (error) throw error;
  const allowed = await memberClientIds(user.id);
  if (!data?.client_id || !allowed.includes(String(data.client_id)))
    throw new Error(NOT_AVAILABLE_MESSAGE);
  return user;
}

const REQUEST_NOT_AVAILABLE = "This isn't available right now. Please contact DABR.";

/** An active member of this client. Staff have their own functions. */
export async function requireClientMember(clientId: unknown): Promise<SignedInUser> {
  const user = await requireUser();
  const id = z.string().uuid(REQUEST_NOT_AVAILABLE).safeParse(clientId);
  if (!id.success || !(await memberClientIds(user.id)).includes(id.data))
    throw new Error(REQUEST_NOT_AVAILABLE);
  return user;
}

/** An active member of the client this request belongs to. */
export async function requireTicketMember(ticketId: unknown): Promise<SignedInUser> {
  const user = await requireUser();
  const id = z.string().uuid(REQUEST_NOT_AVAILABLE).safeParse(ticketId);
  if (!id.success) throw new Error(REQUEST_NOT_AVAILABLE);
  const { data, error } = await getServiceSupabase()
    .from("tickets")
    .select("client_id")
    .eq("id", id.data)
    .maybeSingle();
  if (error) throw error;
  if (!data || !(await memberClientIds(user.id)).includes(String(data.client_id)))
    throw new Error(REQUEST_NOT_AVAILABLE);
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
