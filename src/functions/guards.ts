import { createMiddleware } from "@tanstack/react-start";

/** Refuses anyone who isn't DABR staff before the function does anything. */
export const staffOnly = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const { requireStaff } = await import("@/server/auth");
  await requireStaff();
  return next();
});
