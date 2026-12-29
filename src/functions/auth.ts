import { createServerFn } from "@tanstack/react-start";
import type { SignInInput } from "@/server/auth";

/** The signed-in person, or null. Safe to call signed out. */
export const getMeFn = createServerFn({ method: "GET" }).handler(async () => {
  const { getSignedInUser } = await import("@/server/auth");
  return getSignedInUser();
});

/** Refuses anyone who isn't signed in. */
export const whoAmIFn = createServerFn({ method: "GET" }).handler(async () => {
  const { requireUser } = await import("@/server/auth");
  return { email: (await requireUser()).email };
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
