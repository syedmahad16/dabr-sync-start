/**
 * Review hints: things a reviewer should look at before verifying a client's
 * answer. They never block anything; they make the usual reasons for a carrier
 * rejection or a stalled build visible on the board.
 */
import { parseGroup, WEAK_OPT_IN } from "@/lib/requirement-content";

export interface ReviewHint {
  level: "warn" | "info";
  text: string;
}

const FREE_EMAIL = /@(gmail|yahoo|hotmail|outlook|aol|icloud|live|msn)\.com$/i;

function norm(s: string | undefined | null): string {
  return (s ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function digits(s: string | undefined | null): string {
  return (s ?? "").replace(/\D/g, "");
}

function differs(a: string | undefined, b: string | undefined, compare = norm): boolean {
  return Boolean(a && b && compare(a) && compare(b) && compare(a) !== compare(b));
}

/**
 * @param fields the client's latest answer
 * @param facts confirmed project facts (fact_key -> value)
 */
export function reviewHints(
  templateKey: string | null | undefined,
  fields: Record<string, string>,
  facts: Map<string, string>,
  note?: string | null,
): ReviewHint[] {
  const hints: ReviewHint[] = [];
  const add = (level: ReviewHint["level"], text: string) => hints.push({ level, text });

  switch (templateKey) {
    case "a2p.registration_data": {
      if (differs(fields.legal_name, facts.get("a2p.legal_name")))
        add("warn", `Legal name differs from the confirmed fact "${facts.get("a2p.legal_name")}".`);
      if (differs(fields.ein, facts.get("a2p.ein_number"), digits))
        add("warn", `EIN differs from the confirmed fact ${facts.get("a2p.ein_number")}.`);
      if (fields.business_email && FREE_EMAIL.test(fields.business_email.trim()))
        add(
          "warn",
          "Free email address (Gmail, Yahoo…): carriers often reject these. Ask for one on the business domain.",
        );
      const LLC = /\b(p?llc|l\.l\.c)\b/i;
      const knownLlc = ["a2p.legal_name", "core.business_name"].some((k) =>
        LLC.test(facts.get(k) ?? ""),
      );
      if (
        knownLlc &&
        !LLC.test(fields.legal_name ?? "") &&
        fields.entity_type &&
        !/^llc$/i.test(fields.entity_type)
      )
        add(
          "warn",
          `Our documents say this is an LLC, but the client chose "${fields.entity_type}" and left LLC out of the legal name.`,
        );
      if (LLC.test(fields.legal_name ?? "") && /sole/i.test(fields.entity_type ?? ""))
        add(
          "warn",
          "Legal name ends in LLC/PLLC but business type is Sole Proprietorship. Register it as an LLC.",
        );
      if (
        /\b(inc|corp|corporation)\b/i.test(fields.legal_name ?? "") &&
        /^llc$/i.test(fields.entity_type ?? "")
      )
        add("warn", "Legal name looks like a corporation but business type is LLC.");
      if (fields.opt_in_method && WEAK_OPT_IN.has(fields.opt_in_method))
        add(
          "warn",
          `Opt-in "${fields.opt_in_method}" is not accepted by carriers. A consent checkbox on a form must be built first.`,
        );
      if (
        !fields.opt_in_method &&
        fields.opt_in &&
        !/(check ?box|tick|keyword|form|consent)/i.test(fields.opt_in)
      )
        add(
          "warn",
          "Opt-in answer doesn't describe a written consent (checkbox, keyword or signed form).",
        );
      if (/different legal entity/i.test(fields.entity_scope ?? ""))
        add(
          "warn",
          "Some locations use another legal entity: plan a second A2P brand (or register under the parent).",
        );
      for (const k of ["sample_message_1", "sample_message_2"]) {
        const m = fields[k];
        if (m && !/stop/i.test(m))
          add("info", `Sample message ${k.slice(-1)} has no "Reply STOP" opt-out line.`);
      }
      break;
    }
    case "a2p.dba_confirmed": {
      if (differs(fields.legal_name, facts.get("a2p.legal_name")))
        add("warn", `Legal name differs from the confirmed fact "${facts.get("a2p.legal_name")}".`);
      break;
    }
    case "voice.numbers": {
      for (const row of parseGroup(fields.lines)) {
        const where = row.location ? `${row.location}: ` : "";
        if (/^yes/i.test(row.fallback_forwards ?? ""))
          add("warn", `${where}fallback forwards back to the AI. Calls will loop.`);
        if (/port/i.test(row.number_setup ?? ""))
          add(
            "info",
            `${where}number will be ported: needs the carrier account number, PIN and a recent bill.`,
          );
        if (
          /not sure/i.test(row.number_setup ?? "") ||
          /not sure/i.test(row.fallback_forwards ?? "")
        )
          add("info", `${where}client isn't sure how calls are set up. Confirm on a call.`);
      }
      break;
    }
    case "booking.platform_identified": {
      const rows = parseGroup(fields.platforms);
      const names = rows.map((r) => r.platform ?? "");
      if (names.some((n) => /\b(app|ours|our|branded|custom|not sure|unknown)\b/i.test(n)))
        add(
          "warn",
          'Booking software isn\'t named (e.g. "the app"). We need the vendor to check API access.',
        );
      if (new Set(names.map(norm).filter(Boolean)).size > 1)
        add("info", "Locations use different booking systems: each needs its own integration.");
      break;
    }
    case "ghl.review_funnel_decision":
    case "ghl.custom_dashboard_decision": {
      const key =
        templateKey === "ghl.review_funnel_decision" ? "ghl.review_funnel" : "ghl.custom_dashboard";
      const answer = fields.review_funnel ?? fields.custom_dashboard;
      if (/^yes/i.test(answer ?? "") && !/^yes/i.test(facts.get(key) ?? ""))
        add(
          "warn",
          "Client said yes, but this isn't confirmed in the scope. It may be a change request.",
        );
      break;
    }
    case "ghl.import_file_consent": {
      for (const row of parseGroup(fields.lists)) {
        if (/mixed|no idea/i.test(row.consent ?? ""))
          add(
            "warn",
            `"${row.source || "A list"}" has unclear consent: import it, but exclude it from SMS.`,
          );
        else if (/already get texts/i.test(row.consent ?? ""))
          add(
            "warn",
            `"${row.source || "A list"}": getting service texts isn't consent to marketing texts. Use it for service messages only, or collect consent first.`,
          );
      }
      break;
    }
    case "domain.registrar_identified": {
      if (/web company|nobody/i.test(fields.who_controls ?? ""))
        add(
          "warn",
          "Client doesn't control the domain. Getting DNS access is likely to take time.",
        );
      if (/^yes/i.test(fields.email_provider ?? ""))
        add("info", "Email runs on this domain: keep the MX records when changing DNS.");
      break;
    }
  }

  if (
    note &&
    /\b(don'?t|do not|can'?t|cannot|no) (have|know|access|login)|not sure|waiting|previous owner|we don'?t/i.test(
      note,
    )
  )
    add("warn", "The client's note suggests this isn't actually done.");

  return hints;
}
