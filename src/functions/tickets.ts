import { createServerFn } from "@tanstack/react-start";
import { staffOnly } from "@/functions/guards";
import type { WorkSettings } from "@/lib/business-time";
import type {
  ClientTicketDetail,
  DetailChangeInput,
  FinishResult,
  MoveTicketInput,
  NewRequestInput,
  StaffTicket,
  StaffTicketDetail,
  StuckStep,
  TicketPlanInput,
} from "@/server/tickets";

export type { ClientTicketDetail, FinishResult, StaffTicket, StaffTicketDetail, StuckStep };

// For clients. Each one first checks that this person belongs to that client.

export const listClientTicketsFn = createServerFn({ method: "GET" })
  .validator((input: { clientId: string }) => input)
  .handler(async ({ data }) => {
    const { requireClientMember } = await import("@/server/auth");
    await requireClientMember(data.clientId);
    const { listClientTicketsFn: run } = await import("@/server/tickets");
    return run({ data });
  });

export const getClientTicketFn = createServerFn({ method: "GET" })
  .validator((input: { ticketId: string }) => input)
  .handler(async ({ data }) => {
    const { requireTicketMember } = await import("@/server/auth");
    const user = await requireTicketMember(data.ticketId);
    const { getClientTicketFn: run } = await import("@/server/tickets");
    return run({ data, userId: user.id });
  });

export const createRequestFn = createServerFn({ method: "POST" })
  .validator((input: NewRequestInput) => input)
  .handler(async ({ data }) => {
    const { requireClientMember } = await import("@/server/auth");
    const user = await requireClientMember(data.clientId);
    const { createRequestFn: run } = await import("@/server/tickets");
    return run({ data, actor: { id: user.id, name: user.email } });
  });

export const getClientDetailsFn = createServerFn({ method: "GET" })
  .validator((input: { clientId: string }) => input)
  .handler(async ({ data }) => {
    const { requireClientMember } = await import("@/server/auth");
    await requireClientMember(data.clientId);
    const { getClientDetailsFn: run } = await import("@/server/tickets");
    return run({ data });
  });

export const requestDetailChangeFn = createServerFn({ method: "POST" })
  .validator((input: DetailChangeInput) => input)
  .handler(async ({ data }) => {
    const { requireClientMember } = await import("@/server/auth");
    const user = await requireClientMember(data.clientId);
    const { requestDetailChangeFn: run } = await import("@/server/tickets");
    return run({ data, actor: { id: user.id, name: user.email } });
  });

export const reorderTicketsFn = createServerFn({ method: "POST" })
  .validator((input: { clientId: string; order: string[] }) => input)
  .handler(async ({ data }) => {
    const { requireClientMember } = await import("@/server/auth");
    const user = await requireClientMember(data.clientId);
    const { reorderTicketsFn: run } = await import("@/server/tickets");
    return run({ data, actor: { id: user.id, name: user.email } });
  });

export const clientReplyFn = createServerFn({ method: "POST" })
  .validator((input: { ticketId: string; body: string }) => input)
  .handler(async ({ data }) => {
    const { requireTicketMember } = await import("@/server/auth");
    const user = await requireTicketMember(data.ticketId);
    const { clientReplyFn: run } = await import("@/server/tickets");
    return run({ data, actor: { id: user.id, name: user.email } });
  });

export const cancelRequestFn = createServerFn({ method: "POST" })
  .validator((input: { ticketId: string }) => input)
  .handler(async ({ data }) => {
    const { requireTicketMember } = await import("@/server/auth");
    const user = await requireTicketMember(data.ticketId);
    const { cancelRequestFn: run } = await import("@/server/tickets");
    return run({ data, actor: { id: user.id, name: user.email } });
  });

// For staff.

export const getTicketBoardFn = createServerFn({ method: "GET" })
  .middleware([staffOnly])
  .handler(async () => {
    const { getTicketBoardFn: run } = await import("@/server/tickets");
    return run();
  });

export const getStaffTicketFn = createServerFn({ method: "GET" })
  .middleware([staffOnly])
  .validator((input: { ticketId: string }) => input)
  .handler(async ({ data }) => {
    const { getStaffTicketFn: run } = await import("@/server/tickets");
    return run({ data });
  });

export const staffReplyFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: { ticketId: string; body: string; wait: boolean }) => input)
  .handler(async ({ data, context }) => {
    const { staffReplyFn: run } = await import("@/server/tickets");
    return run({ data, actor: context.staff });
  });

export const addNoteFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: { ticketId: string; body: string }) => input)
  .handler(async ({ data, context }) => {
    const { addNoteFn: run } = await import("@/server/tickets");
    return run({ data, actor: context.staff });
  });

export const planTicketFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: TicketPlanInput) => input)
  .handler(async ({ data, context }) => {
    const { planTicketFn: run } = await import("@/server/tickets");
    return run({ data, actor: context.staff });
  });

export const moveTicketFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: MoveTicketInput) => input)
  .handler(async ({ data, context }) => {
    const { moveTicketFn: run } = await import("@/server/tickets");
    return run({ data, actor: context.staff });
  });

export const revertTicketFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: { ticketId: string; force?: boolean }) => input)
  .handler(async ({ data, context }) => {
    const { revertTicketFn: run } = await import("@/server/tickets");
    return run({ data, actor: context.staff });
  });

export const setSlotsFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: { clientId: string; slots: number }) => input)
  .handler(async ({ data }) => {
    const { setSlotsFn: run } = await import("@/server/tickets");
    return run({ data });
  });

export const saveWorkSettingsFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: WorkSettings) => input)
  .handler(async ({ data }) => {
    const { saveWorkSettingsFn: run } = await import("@/server/tickets");
    return run({ data });
  });
