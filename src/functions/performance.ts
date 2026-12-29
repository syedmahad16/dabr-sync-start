import { createServerFn } from "@tanstack/react-start";
import { staffOnly } from "@/functions/guards";
import type {
  CheckInput,
  ConnectInput,
  PerformanceInput,
  PerformanceSetup,
  PerformanceView,
} from "@/server/performance";

export type { PerformanceSetup, PerformanceView };

export const getMyPerformanceFn = createServerFn({ method: "GET" })
  .validator((input: PerformanceInput) => input)
  .handler(async ({ data }) => {
    const { requireClientMember } = await import("@/server/auth");
    await requireClientMember(data.clientId);
    const { getMyPerformanceFn: run } = await import("@/server/performance");
    return run({ data });
  });

export const getPerformanceFn = createServerFn({ method: "GET" })
  .middleware([staffOnly])
  .validator((input: PerformanceInput) => input)
  .handler(async ({ data }) => {
    const { getPerformanceFn: run } = await import("@/server/performance");
    return run({ data });
  });

export const getPerformanceSetupFn = createServerFn({ method: "GET" })
  .middleware([staffOnly])
  .validator((input: { clientId: string }) => input)
  .handler(async ({ data }) => {
    const { getPerformanceSetupFn: run } = await import("@/server/performance");
    return run({ data });
  });

export const connectAccountFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: ConnectInput) => input)
  .handler(async ({ data }) => {
    const { connectAccountFn: run } = await import("@/server/performance");
    return run({ data });
  });

export const replaceTokenFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: { connectionId: string; token: string }) => input)
  .handler(async ({ data }) => {
    const { replaceTokenFn: run } = await import("@/server/performance");
    return run({ data });
  });

export const disconnectAccountFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: { connectionId: string }) => input)
  .handler(async ({ data }) => {
    const { disconnectAccountFn: run } = await import("@/server/performance");
    return run({ data });
  });

export const setPerformanceVisibleFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: { clientId: string; visible: boolean }) => input)
  .handler(async ({ data }) => {
    const { setPerformanceVisibleFn: run } = await import("@/server/performance");
    return run({ data });
  });

export const addCheckFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: CheckInput) => input)
  .handler(async ({ data, context }) => {
    const { addCheckFn: run } = await import("@/server/performance");
    return run({ data, actor: context.staff });
  });
