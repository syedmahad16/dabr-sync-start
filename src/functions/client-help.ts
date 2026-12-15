import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { FEATURE_LABELS, GATE_LABELS, MODULE_LABELS } from "@/lib/domain";
import { FACT_CATALOG } from "@/lib/fact-catalog";
import { clientText } from "@/lib/client-brand";
import { fillSteps, getRequirementContent, type RequirementField } from "@/lib/requirement-content";
import { getServiceSupabase } from "@/server/db";
import { parseModelJson } from "@/functions/extract";
import { callModel } from "@/server/ai";
import { looksLikeSecret, SECRET_WARNING } from "@/lib/secret-check";

/**
 * "Ask AI" on the client portal: explains the step the client is looking at
 * (what it means, why we ask, how to find the answer). It only explains: it
 * can't answer for the client, change anything or see agency notes.
 */

const HELP_PROMPT = `You are DABR's onboarding helper, talking to a CLIENT (a small business owner, usually not technical) who is filling in an onboarding step for the marketing agency DABR. DABR is setting up the Dabr Platform for them (DABR's own all-in-one platform: CRM, AI phone/text assistants, booking, website, texting (A2P 10DLC) and so on).

You help them understand the CURRENT STEP: what it is asking, why DABR needs it, what each box means, where to find the information, and what a good answer looks like. You also know their PROJECT SCOPE (what DABR agreed to build, the details already confirmed, and their full list of onboarding steps), so you can answer questions like "is X part of my project?" or "why is this step here?".

Rules:
- Plain, friendly, short. 2 to 6 sentences, or a short numbered list for how-to. No jargon; if you must use a term (A2P, EIN, DNS, sub-account...), explain it in a few words.
- Explain using the step details given. If the step doesn't say why, give the usual reason an agency needs this to set up the Dabr Platform, and say "usually".
- NEVER ask for, accept or repeat passwords, one-time codes, card or bank numbers, or full ID numbers. DABR never needs passwords: access is given by inviting DABR's email as a user. If they paste one, tell them to delete it and change that password.
- Scope questions: answer ONLY from the PROJECT SCOPE given. Quote the deliverable that matches. If something isn't listed there, say it isn't in the agreed scope as far as you can see, and suggest asking DABR (a change request). Be precise about what kind of thing it is: an "AI text assistant" replies to messages; it is not a phone AI. If the scope and a step seem to disagree (e.g. a step about phone lines for an AI when the scope only lists a text assistant), say so honestly and suggest using "I can't do this yet" to ask DABR.
- Don't make up facts about their business, DABR's pricing, deadlines or contract. If you don't know, say so and suggest the "I can't do this yet" button under the step: they write what's in the way and the DABR team helps. Suggest it too when they genuinely can't get the information.
- You can't fill in or submit the form. Don't claim to have done anything.
- If they ask about something unrelated to their onboarding, steer back politely.
- Use the client's own words when it helps; no markdown headings or bold.
- Branding (very important): the platform is called "Dabr Platform" (or just "Dabr" when you mean the company). NEVER write GHL, GoHighLevel or HighLevel, even if the client uses those words; answer about "the Dabr Platform" instead. Say "your Dabr Platform account", never "sub-account".

Return JSON: {"reply": string}`;

const msgSchema = z.object({
  role: z.enum(["client", "ai"]),
  text: z.string().max(4000),
});

const inputSchema = z.object({
  projectId: z.string().uuid(),
  requirementId: z.string().uuid(),
  message: z.string().trim().min(1).max(1500),
  history: z.array(msgSchema).max(30).default([]),
});

const FACT_LABELS = new Map(FACT_CATALOG.map((f) => [f.key, f.label]));
const STATUS_WORDS: Record<string, string> = {
  not_started: "to do",
  requested: "to do",
  submitted: "sent, DABR reviewing",
  verified: "done",
  rejected: "sent back",
  waived: "not needed",
};

function describeField(f: RequirementField, depth = 0): string {
  const pad = "  ".repeat(depth);
  const bits = [
    `${pad}- ${f.label}${f.optional ? " (optional)" : ""} [${f.inputType}]`,
    f.hint ? `hint: ${f.hint}` : "",
    f.options?.length ? `choices: ${f.options.join(" / ")}` : "",
  ].filter(Boolean);
  const sub = (f.subfields ?? []).map((s) => describeField(s, depth + 1));
  return [bits.join(" | "), ...sub].join("\n");
}

export const clientHelpChatFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ data }) => {
    // Also checked here, in case the page check is bypassed: secrets never reach the AI.
    if (looksLikeSecret(data.message)) return { reply: SECRET_WARNING };
    const supabase = getServiceSupabase();
    // Load the step from the database so the help only ever sees this project's
    // client-facing step, never agency tasks or another project's data.
    const [
      { data: project },
      { data: req },
      { data: platformFact },
      { data: allReqs },
      { data: facts },
    ] = await Promise.all([
      supabase.from("projects").select("name").eq("id", data.projectId).maybeSingle(),
      supabase
        .from("requirements")
        .select("*")
        .eq("id", data.requirementId)
        .eq("project_id", data.projectId)
        .maybeSingle(),
      supabase
        .from("facts")
        .select("value")
        .eq("project_id", data.projectId)
        .eq("fact_key", "booking.platform")
        .eq("status", "confirmed")
        .maybeSingle(),
      // The agreed scope summary and the client's own steps (not agency tasks).
      supabase
        .from("requirements")
        .select("title, status, template_key, description, owner")
        .eq("project_id", data.projectId),
      supabase
        .from("facts")
        .select("fact_key, value")
        .eq("project_id", data.projectId)
        .eq("status", "confirmed"),
    ]);
    if (!project || !req || req.owner !== "client") throw new Error("This step wasn't found.");

    const content = getRequirementContent(req.template_key, {
      description: req.description,
      fields: req.fields,
      type: req.type,
    });
    const steps = content.steps
      ? fillSteps(content.steps, { platform: platformFact?.value ?? null })
      : [];
    const fields = content.fields ?? [];

    const step = [
      `CLIENT BUSINESS: ${project.name}`,
      `STEP TITLE: ${req.title}`,
      `KIND: ${req.type} (info = questions to answer, decision = a choice, file = something to upload or link, access = invite DABR's email to a tool, approval = approve something DABR made)`,
      `PART OF: ${MODULE_LABELS[req.module as keyof typeof MODULE_LABELS] ?? req.module}; stage: ${GATE_LABELS[req.gate as keyof typeof GATE_LABELS] ?? req.gate}`,
      req.blocks
        ? `UNLOCKS: ${FEATURE_LABELS[req.blocks as keyof typeof FEATURE_LABELS] ?? req.blocks}`
        : "",
      content.why ? `WHY WE ASK (shown to the client): ${content.why}` : "",
      req.description && req.description !== content.why
        ? `STEP DESCRIPTION: ${String(req.description).slice(0, 1500)}`
        : "",
      content.review ? `WHAT THEY'RE APPROVING:\n${content.review.slice(0, 2000)}` : "",
      steps.length
        ? `HOW-TO STEPS SHOWN:\n${steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}`
        : "",
      fields.length ? `BOXES TO FILL IN:\n${fields.map((f) => describeField(f)).join("\n")}` : "",
      req.status === "rejected" && req.rejection_reason
        ? `DABR SENT IT BACK BECAUSE: ${req.rejection_reason}`
        : "",
    ]
      .filter(Boolean)
      .join("\n");

    const scopeSummary = (allReqs ?? []).find(
      (r) => r.template_key === "core.scope_confirm",
    )?.description;
    const clientSteps = (allReqs ?? []).filter((r) => r.owner === "client");
    const scope = [
      "PROJECT SCOPE",
      scopeSummary ? `Agreed scope summary:\n${String(scopeSummary).slice(0, 4000)}` : "",
      (facts ?? []).length
        ? `Confirmed details:\n${(facts ?? [])
            .map(
              (f) =>
                `- ${FACT_LABELS.get(f.fact_key) ?? f.fact_key}: ${String(f.value).slice(0, 300)}`,
            )
            .join("\n")}`
        : "",
      clientSteps.length
        ? `The client's onboarding steps (${clientSteps.length}):\n${clientSteps
            .map((r) => `- ${r.title} [${STATUS_WORDS[r.status as string] ?? r.status}]`)
            .join("\n")}`
        : "",
    ]
      .filter(Boolean)
      .join("\n");

    const history = data.history
      .filter((m) => !looksLikeSecret(m.text))
      .slice(-12)
      .map((m) => `${m.role === "client" ? "Client" : "You"}: ${m.text.slice(0, 1500)}`)
      .join("\n");

    // The AI never sees the vendor name, so it can't repeat it.
    const prompt = clientText(
      `${scope}\n\nCURRENT STEP\n${step}\n\n${history ? `CONVERSATION SO FAR:\n${history}\n\n` : ""}Client: ${data.message}`,
    );
    const res = await callModel(prompt, HELP_PROMPT, {
      prefer: "groq",
      timeoutMs: 30000,
      feature: "client help",
    });
    const parsed = parseModelJson<{ reply?: unknown }>(res.text);
    const reply =
      typeof parsed?.reply === "string" && parsed.reply.trim()
        ? parsed.reply.trim()
        : res.text.trim().startsWith("{")
          ? ""
          : res.text.trim();
    return {
      // Backstop: even if the AI says the vendor name, the client sees "Dabr Platform".
      reply: clientText(
        (reply || "Sorry, I couldn't put an answer together. Please try asking another way.")
          .replace(/\*\*(.+?)\*\*/g, "$1")
          .replace(/^#{1,6}\s+/gm, ""),
      ),
    };
  });
