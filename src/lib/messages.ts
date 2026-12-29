export interface MessageContext {
  firstName: string;
  requirementTitle?: string;
  why?: string;
  unblocks?: string;
  minutes?: number;
  link?: string;
  reason?: string;
  toFix?: string;
  nextRequirementTitle?: string;
  thirdParty?: string;
  submittedDate?: string;
  expectedDays?: number;
  currentDay?: number;
  deadline?: string;
  scopeSummary?: string;
  handoffItems?: string;
  checkInDate?: string;
}

export const MESSAGE_TEMPLATES = {
  request_day0: (c: MessageContext) =>
    `Hi ${c.firstName} — we need one thing from you to keep your build on track.\n\nWhat: ${c.requirementTitle}\nWhy: ${c.why ?? "Required for your build."}\nWhat this unblocks: ${c.unblocks ?? "Next stage"}\nTime: ~${c.minutes ?? 5} minutes\n\n${c.link ?? ""}\n\nHit reply if you have questions. — Mahad`,

  reminder_day2: (c: MessageContext) =>
    `Hi ${c.firstName} — quick reminder that ${c.requirementTitle} is still open. It's blocking ${c.unblocks ?? "your build"}. ${c.minutes ? `About ${c.minutes} minutes when you get a chance.` : "Your answers are saved as you go."}\n\n${c.link ?? ""}`,

  reminder_day4: (c: MessageContext) =>
    `Hi ${c.firstName} — ${c.requirementTitle} has been open for 4 days. Quick version: ${c.why ?? "please complete this step"}. Your ${c.unblocks ?? "build"} is waiting on it.\n\n${c.link ?? ""}`,

  escalation_day6: (c: MessageContext) =>
    `Hi ${c.firstName} — ${c.requirementTitle} has been open for 6 days. This is holding up ${c.unblocks ?? "your build"}. If it's easier, we can do it together on a quick call${c.link ? `: ${c.link}` : ""}. Or reply and tell us what's in the way.`,

  verified: (c: MessageContext) =>
    `✅ ${c.requirementTitle} verified. You're clear on this step. Next: ${c.nextRequirementTitle ?? "We will notify you shortly"}.\n\n${c.link ?? ""}`,

  rejected: (c: MessageContext) =>
    `Hi ${c.firstName} — ${c.requirementTitle} didn't pass.\n\nReason: ${c.reason}\nTo fix: ${c.toFix}\n\n${c.link ?? ""}`,

  waiting_third_party: (c: MessageContext) =>
    `Waiting on ${c.thirdParty ?? "carrier/registrar"} — this is not waiting on you. We submitted on ${c.submittedDate ?? "recently"}. Expected window: ~${c.expectedDays ?? 30} days. Current day: ${c.currentDay ?? 1}. We'll let you know the moment it clears.`,

  approval_request: (c: MessageContext) =>
    `Hi ${c.firstName} — ready for your approval: ${c.requirementTitle}.\n\nDeadline: ${c.deadline ?? "3 business days"}\n\nAfter this, any changes become change requests with an hours estimate.\n\n${c.link ?? ""}`,

  scope_confirmation: (c: MessageContext) =>
    `Hi ${c.firstName} — before we start building, please confirm the scope you're expecting:\n\n${c.scopeSummary ?? ""}\n\nAnything not listed here becomes a change request. This protects both of us.\n\n${c.link ?? ""}`,

  import_file_consent: (c: MessageContext) =>
    `Hi ${c.firstName} — if you're sending us a file of contacts to upload into DABR, please add a column next to each contact saying whether they gave consent to receive text messages (yes / no). Contacts marked "no" or left blank won't receive texts.\n\n${c.link ?? ""}`,

  go_live: (c: MessageContext) =>
    `🎉 You're live.\n\nHere's what to do next: ${c.handoffItems ?? "Check your inbox for documentation."}\n\nFull documentation: ${c.link ?? ""}\n\nWe'll check in on ${c.checkInDate ?? "next week"}. — Mahad`,
};
