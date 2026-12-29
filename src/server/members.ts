import { getRequestUrl } from "@tanstack/react-start/server";
import { z } from "zod";
import { getAuthClient, requireUser, type SignedInUser } from "@/server/auth";
import { getServiceSupabase } from "@/server/db";
import { emailConfigured, savedAppUrl, sendLinkEmail } from "@/server/email";

const INVITE_DAYS = 7;
const emailSchema = z.string().trim().toLowerCase().email("Enter a valid email address.").max(200);
const passwordSchema = z
  .string()
  .min(10, "Use at least 10 characters.")
  // The login service only looks at the first 72 characters.
  .max(72, "Use 72 characters or fewer.");
const tokenSchema = z.string().min(20).max(200);

async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

function newToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

async function appUrl(path: string): Promise<string> {
  const base =
    (await savedAppUrl()) || getRequestUrl({ xForwardedHost: true, xForwardedProto: true }).origin;
  return new URL(path, base).toString();
}

export interface ClientMember {
  id: string;
  email: string;
  status: "invited" | "active";
  expired: boolean;
}

export interface ClientAccess {
  id: string;
  name: string;
  members: ClientMember[];
  projects: Array<{ id: string; name: string; archived: boolean }>;
}

/** Every client with its people and onboardings, or just the one asked for. */
export async function listClientsFn(input: {
  data: { projectId?: string };
}): Promise<{ clients: ClientAccess[]; emailConfigured: boolean }> {
  const { projectId } = z.object({ projectId: z.string().uuid().optional() }).parse(input.data);
  const supabase = getServiceSupabase();
  let clientId: string | null = null;
  if (projectId) {
    const { data, error } = await supabase
      .from("projects")
      .select("client_id")
      .eq("id", projectId)
      .maybeSingle();
    if (error) throw error;
    if (!data?.client_id) return { clients: [], emailConfigured: await emailConfigured() };
    clientId = String(data.client_id);
  }
  let query = supabase
    .from("clients")
    .select(
      "id, name, client_members(id, invited_email, status, invite_expires_at), projects(id, name, archived_at)",
    )
    .order("name");
  if (clientId) query = query.eq("id", clientId);
  const { data, error } = await query;
  if (error) throw error;
  return {
    emailConfigured: await emailConfigured(),
    clients: (data ?? []).map((c) => ({
      id: String(c.id),
      name: String(c.name),
      members: c.client_members
        .filter((m) => m.status !== "removed")
        .map((m) => ({
          id: String(m.id),
          email: String(m.invited_email),
          status: m.status as ClientMember["status"],
          expired: m.status === "invited" && Date.parse(m.invite_expires_at ?? "") < Date.now(),
        })),
      projects: c.projects.map((p) => ({
        id: String(p.id),
        name: String(p.name),
        archived: Boolean(p.archived_at),
      })),
    })),
  };
}

/** Invites someone, or replaces an earlier invite (its old link stops working). */
export async function inviteMemberFn(input: { data: { clientId: string; email: string } }) {
  const parsed = z
    .object({ clientId: z.string().uuid(), email: emailSchema })
    .safeParse(input.data);
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);
  const { clientId, email } = parsed.data;
  const supabase = getServiceSupabase();
  const { data: client, error } = await supabase
    .from("clients")
    .select("name, client_members(invited_email, status)")
    .eq("id", clientId)
    .single();
  if (error) throw error;
  if (client.client_members.some((m) => m.invited_email === email && m.status === "active"))
    throw new Error(`${email} already has access.`);

  const token = newToken();
  const { error: saveErr } = await supabase.from("client_members").upsert(
    {
      client_id: clientId,
      invited_email: email,
      user_id: null,
      status: "invited",
      invite_token_hash: await sha256(token),
      invite_expires_at: new Date(Date.now() + INVITE_DAYS * 86_400_000).toISOString(),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "client_id,invited_email" },
  );
  if (saveErr) throw saveErr;
  const link = await appUrl(`/invite?token=${token}`);
  const emailed = await sendLinkEmail({
    to: email,
    subject: "Your DABR client portal",
    text: `DABR has set up a client portal for ${client.name}. Choose a password to get started. This link works once and expires in ${INVITE_DAYS} days.`,
    button: "Open your portal",
    url: link,
  });
  return { link, emailed };
}

const memberSchema = z.object({ memberId: z.string().uuid() });

/** Cancels an invite or removes access. Takes effect on their next action. */
export async function removeMemberFn(input: { data: { memberId: string } }) {
  const { memberId } = memberSchema.parse(input.data);
  const { error } = await getServiceSupabase()
    .from("client_members")
    .update({ status: "removed", updated_at: new Date().toISOString() })
    .eq("id", memberId);
  if (error) throw error;
  return { ok: true };
}

type InviteState = "valid" | "used" | "expired" | "invalid";

async function findInvite(token: unknown) {
  const parsed = tokenSchema.safeParse(token);
  if (!parsed.success) return { state: "invalid" as InviteState, member: null };
  const { data, error } = await getServiceSupabase()
    .from("client_members")
    .select("id, invited_email, status, invite_expires_at, clients(name)")
    .eq("invite_token_hash", await sha256(parsed.data))
    .maybeSingle();
  if (error) throw error;
  if (!data || data.status === "removed") return { state: "invalid" as InviteState, member: null };
  if (data.status === "active") return { state: "used" as InviteState, member: null };
  if (Date.parse(data.invite_expires_at ?? "") < Date.now())
    return { state: "expired" as InviteState, member: null };
  const client = data.clients as unknown as { name: string } | null;
  return {
    state: "valid" as InviteState,
    member: {
      id: String(data.id),
      email: String(data.invited_email),
      clientName: client?.name ?? "",
    },
  };
}

export async function getInviteFn(input: { data: string }) {
  const { state, member } = await findInvite(input.data);
  return { state, email: member?.email ?? null, clientName: member?.clientName ?? null };
}

const INVITE_GONE = "This invite no longer works. Please ask DABR for a new one.";

async function activate(memberId: string, user: SignedInUser): Promise<boolean> {
  // "status = invited" makes sure one link can only ever be used once.
  const { data, error } = await getServiceSupabase()
    .from("client_members")
    .update({ status: "active", user_id: user.id, updated_at: new Date().toISOString() })
    .eq("id", memberId)
    .eq("status", "invited")
    .select("id");
  if (error) throw error;
  return (data ?? []).length === 1;
}

/** New person: creates their login with the password they chose and signs them in. */
export async function acceptInviteFn(input: {
  data: { token: string; password: string };
}): Promise<{ error: string | null; hasAccount?: boolean }> {
  const password = passwordSchema.safeParse(input.data.password);
  if (!password.success) return { error: password.error.issues[0].message };
  const { member } = await findInvite(input.data.token);
  if (!member) return { error: INVITE_GONE };
  const { data, error } = await getServiceSupabase().auth.admin.createUser({
    email: member.email,
    password: password.data,
    email_confirm: true,
  });
  if (error?.code === "email_exists")
    return {
      error: "You already have a login. Sign in with your existing password to accept.",
      hasAccount: true,
    };
  if (error?.code === "weak_password")
    return { error: "That password is too easy to guess. Please choose another." };
  if (error || !data.user) {
    console.error("[invite] creating the login failed", error?.code);
    return { error: "We couldn't set up your login. Please try again." };
  }
  if (!(await activate(member.id, { id: data.user.id, email: member.email })))
    return { error: INVITE_GONE };
  const { error: signInErr } = await getAuthClient().auth.signInWithPassword({
    email: member.email,
    password: password.data,
  });
  return { error: signInErr ? "Your login is ready. Please sign in." : null, hasAccount: true };
}

/** Someone who already has a login accepts while signed in with the invited email. */
export async function acceptInviteSignedInFn(input: {
  data: string;
}): Promise<{ error: string | null }> {
  const user = await requireUser();
  const { member } = await findInvite(input.data);
  if (!member) return { error: INVITE_GONE };
  if (member.email !== user.email.toLowerCase())
    return { error: `This invite is for ${member.email}. Sign in with that email to accept it.` };
  return { error: (await activate(member.id, user)) ? null : INVITE_GONE };
}

/** A one-time link to choose a new password, or null when there's no such login. */
async function resetLink(email: string): Promise<string | null> {
  const { data, error } = await getServiceSupabase().auth.admin.generateLink({
    type: "recovery",
    email,
  });
  if (error || !data.properties) return null;
  return await appUrl(`/reset-password?token=${encodeURIComponent(data.properties.hashed_token)}`);
}

/** Staff copy this for a client who forgot their password. Never for a staff login. */
export async function createResetLinkFn(input: { data: { memberId: string } }) {
  const { memberId } = memberSchema.parse(input.data);
  const supabase = getServiceSupabase();
  const { data: m, error } = await supabase
    .from("client_members")
    .select("invited_email, user_id, status")
    .eq("id", memberId)
    .single();
  if (error) throw error;
  if (m.status !== "active" || !m.user_id)
    throw new Error("They haven't accepted their invite yet.");
  const { data: staff, error: staffErr } = await supabase
    .from("staff")
    .select("user_id")
    .eq("user_id", m.user_id)
    .maybeSingle();
  if (staffErr) throw staffErr;
  if (staff) throw new Error("This is a staff login. They can reset it themselves.");
  const link = await resetLink(String(m.invited_email));
  if (!link) throw new Error("Couldn't create a reset link. Please try again.");
  return { link };
}

/** Always answers the same, so nobody can find out who has a login. */
export async function requestPasswordResetFn(input: { data: { email: string } }) {
  const email = emailSchema.safeParse(input.data.email);
  if (!(await emailConfigured())) return { emailed: false };
  if (email.success) {
    const link = await resetLink(email.data);
    if (link)
      await sendLinkEmail({
        to: email.data,
        subject: "Choose a new password",
        text: "Someone asked to reset the password for your DABR client portal. If it wasn't you, ignore this email and nothing changes.",
        button: "Choose a new password",
        url: link,
      });
  }
  return { emailed: true };
}

export async function resetPasswordFn(input: {
  data: { token: string; password: string };
}): Promise<{ error: string | null }> {
  const password = passwordSchema.safeParse(input.data.password);
  if (!password.success) return { error: password.error.issues[0].message };
  const token = tokenSchema.safeParse(input.data.token);
  const auth = getAuthClient().auth;
  const gone = "This link has expired or was already used. Please ask for a new one.";
  if (!token.success) return { error: gone };
  const { error } = await auth.verifyOtp({ token_hash: token.data, type: "recovery" });
  if (error) return { error: gone };
  const { error: updateErr } = await auth.updateUser({ password: password.data });
  if (updateErr && updateErr.code !== "same_password") {
    await auth.signOut({ scope: "local" });
    return { error: "That password can't be used. Ask for a new link and choose another one." };
  }
  await auth.signOut({ scope: "others" });
  return { error: null };
}
