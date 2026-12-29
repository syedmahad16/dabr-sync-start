import { createServerFn } from "@tanstack/react-start";
import { staffOnly } from "@/functions/guards";
import type { EmailSettings, EmailSettingsInput } from "@/server/email";

export type { EmailSettings };

export const getEmailSettingsFn = createServerFn({ method: "GET" })
  .middleware([staffOnly])
  .handler(async () => {
    const { getEmailSettingsFn: run } = await import("@/server/email");
    return run();
  });

export const saveEmailSettingsFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: EmailSettingsInput) => input)
  .handler(async ({ data }) => {
    const { saveEmailSettingsFn: run } = await import("@/server/email");
    return run({ data });
  });

export const sendTestEmailFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .handler(async () => {
    const { requireUser } = await import("@/server/auth");
    const { sendTestEmailFn: run } = await import("@/server/email");
    return run({ to: (await requireUser()).email });
  });

export const retryEmailFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: { emailId: string }) => input)
  .handler(async ({ data }) => {
    const { retryEmailFn: run } = await import("@/server/email");
    return run({ data });
  });

export const pauseRemindersFn = createServerFn({ method: "POST" })
  .middleware([staffOnly])
  .validator((input: { clientId: string; paused: boolean }) => input)
  .handler(async ({ data }) => {
    const { pauseRemindersFn: run } = await import("@/server/reminders");
    return run({ data });
  });
