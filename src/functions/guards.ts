import { createMiddleware } from "@tanstack/react-start";

/** Refuses anyone who isn't DABR staff, and tells the function who is asking. */
export const staffOnly = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const { requireStaff } = await import("@/server/auth");
  return next({ context: { staff: await requireStaff() } });
});
