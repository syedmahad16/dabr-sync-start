import { createServerFn } from "@tanstack/react-start";
import { staffOnly } from "@/functions/guards";
import type { Me, SignInInput } from "@/server/auth";
import type { ClientAccess, ClientMember } from "@/server/members";

export type { ClientAccess, ClientMember, Me };

/** The signed-in person and their role, or null. Safe to call signed out. */
export const getMeFn = createServerFn({ method: "GET" }).handler(async () => {
  const { getMe } = await import("@/server/auth");
  return getMe();
});

export const signInFn = createServerFn({ method: "POST" })
  .validator((input: SignInInput) => input)
  .handler(async ({ data }) => {
    const { signInFn: run } = await import("@/server/auth");
    return run({ data });
  });

export const signOutFn = createServerFn({ method: "POST" }).handler(async () => {
  const { signOutFn: run } = await import("@/server/auth");
  return run();
});

// Staff manage who can open a client's portal.
export const listClientsFn = createServerFn({ method: "GET" })
  .middleware([staffOnly])
  .validator((input: { projectId?: string }) => input)
  .handler(async ({ data }) => {
    const { listClientsFn: run } = await import("@/server/members");
    return run({ data });
  });

export const inviteMemberFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: { clientId: string; email: string }) => input)
  .handler(async ({ data }) => {
    const { inviteMemberFn: run } = await import("@/server/members");
    return run({ data });
  });

export const removeMemberFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: { memberId: string }) => input)
  .handler(async ({ data }) => {
    const { removeMemberFn: run } = await import("@/server/members");
    return run({ data });
  });

export const createResetLinkFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: { memberId: string }) => input)
  .handler(async ({ data }) => {
    const { createResetLinkFn: run } = await import("@/server/members");
    return run({ data });
  });

// Open to signed-out people: each one checks its own one-time link.
export const getInviteFn = createServerFn({ method: "GET" })
  .validator((input: string) => input)
  .handler(async ({ data }) => {
    const { getInviteFn: run } = await import("@/server/members");
    return run({ data });
  });

export const acceptInviteFn = createServerFn({ method: "POST" })
  .validator((input: { token: string; password: string }) => input)
  .handler(async ({ data }) => {
    const { acceptInviteFn: run } = await import("@/server/members");
    return run({ data });
  });

export const acceptInviteSignedInFn = createServerFn({ method: "POST" })
  .validator((input: string) => input)
  .handler(async ({ data }) => {
    const { acceptInviteSignedInFn: run } = await import("@/server/members");
    return run({ data });
  });

export const requestPasswordResetFn = createServerFn({ method: "POST" })
  .validator((input: { email: string }) => input)
  .handler(async ({ data }) => {
    const { requestPasswordResetFn: run } = await import("@/server/members");
    return run({ data });
  });

export const resetPasswordFn = createServerFn({ method: "POST" })
  .validator((input: { token: string; password: string }) => input)
  .handler(async ({ data }) => {
    const { resetPasswordFn: run } = await import("@/server/members");
    return run({ data });
  });
