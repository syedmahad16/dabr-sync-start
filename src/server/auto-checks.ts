import { parseGroup } from "@/lib/requirement-content";

/**
 * Automated checks that run when a client submits a requirement.
 * Only checks that can be decided by a machine live here; the rest
 * (access_test_manual, workflow tests...) are recorded by Mahad on the board.
 */

export type CheckResult = { result: "pass" | "warn" | "fail"; message: string };

export const AUTOMATED_CHECKS = new Set(["same_number", "url_live", "privacy_page_live"]);

export function checkSameNumber(aiNumber: string, fallbackNumber: string): CheckResult {
  const norm = (s: string) => s.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  const a = norm(aiNumber ?? "");
  const b = norm(fallbackNumber ?? "");
  if (!a || !b) {
    return { result: "warn", message: "One of the phone numbers is missing." };
  }
  if (a === b) {
    return {
      result: "fail",
      message:
        "The AI number and the human fallback are the same. Calls will loop. Please provide a different fallback number.",
    };
  }
  return { result: "pass", message: "AI and fallback numbers differ." };
}

function normalizeUrl(raw: string): URL | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    const host = url.hostname.toLowerCase();
    // Never let a client-supplied link make the server call internal addresses.
    if (
      host === "localhost" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host.startsWith("[")
    ) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

/** "www.example.com/x" -> "example.com" (good enough to compare a client's own domains). */
export function baseDomain(raw: string | undefined | null): string | null {
  const url = normalizeUrl(raw ?? "");
  if (!url) return null;
  const parts = url.hostname
    .toLowerCase()
    .replace(/^www\./, "")
    .split(".");
  // Keep 3 labels for country-style suffixes (example.co.uk), else 2.
  const keep =
    parts.length > 2 && parts[parts.length - 2].length <= 3 && parts[parts.length - 1].length === 2
      ? 3
      : 2;
  return parts.slice(-keep).join(".");
}

export async function checkUrlLive(
  raw: string,
  opts: { mustContain?: RegExp } = {},
): Promise<CheckResult> {
  const url = normalizeUrl(raw);
  if (!url) {
    return {
      result: "fail",
      message: `That doesn't look like a valid public web address: ${raw || "(empty)"}`,
    };
  }
  try {
    const res = await fetch(url.toString(), {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(8000),
      headers: { "user-agent": "Mozilla/5.0 (compatible; OnboardingLinkCheck/1.0)" },
    });
    if (res.ok && opts.mustContain) {
      const body = (await res.text()).slice(0, 400_000);
      if (!opts.mustContain.test(body)) {
        return {
          result: "warn",
          message: `The page loads, but it doesn't look like the right page: ${url}`,
        };
      }
    }
    if (res.ok) return { result: "pass", message: `Link loads (HTTP ${res.status}).` };
    // Some sites block bots; treat auth/forbidden as "needs a human look".
    if (res.status === 401 || res.status === 403 || res.status === 429) {
      return {
        result: "warn",
        message: `The site refused our automated check (HTTP ${res.status}). Mahad will check it by hand.`,
      };
    }
    return {
      result: "fail",
      message: `The link you provided isn't loading (HTTP ${res.status}). Please check it: ${url}`,
    };
  } catch {
    return {
      result: "fail",
      message: `The link you provided isn't loading (timeout or unreachable). Please check it: ${url}`,
    };
  }
}

const URL_IN_TEXT = /\bhttps?:\/\/[^\s<>"')]+/gi;

export interface AutoCheckRun {
  check_key: string;
  result: CheckResult["result"];
  message: string;
  details: Record<string, unknown>;
}

export interface AutoCheckContext {
  /** The client's own domain(s), e.g. from the domain.url fact or the A2P form. */
  clientDomains?: string[];
}

const LOOP_MESSAGE =
  "Your fallback number forwards back to the AI line, so unanswered calls will loop between the two. Please give a fallback that rings a person and doesn't forward (e.g. a manager's mobile).";

/** One location's line setup: same number, or a fallback that forwards back to the AI. */
export function checkLineSetup(row: Record<string, string>): CheckResult {
  if (/^yes/i.test(row.fallback_forwards ?? "")) return { result: "fail", message: LOOP_MESSAGE };
  const newNumber = /new number/i.test(row.number_setup ?? "");
  if (newNumber && !(row.ai_number ?? "").trim()) {
    return (row.fallback_number ?? "").replace(/\D/g, "").length >= 7
      ? { result: "pass", message: "New AI number from DABR; fallback provided." }
      : { result: "warn", message: "The fallback number is missing." };
  }
  return checkSameNumber(row.ai_number ?? "", row.fallback_number ?? "");
}

/** Runs every automated check attached to a requirement template. */
export async function runAutoChecks(
  checkKeys: string[],
  fields: Record<string, string>,
  freeText: string,
  ctx: AutoCheckContext = {},
): Promise<AutoCheckRun[]> {
  const runs: AutoCheckRun[] = [];

  for (const key of checkKeys) {
    if (!AUTOMATED_CHECKS.has(key)) continue;

    if (key === "same_number") {
      // One pair per location (group "lines"), or a single pair for older submissions.
      const rows = fields.lines
        ? parseGroup(fields.lines)
        : [
            {
              location: "",
              ai_number: fields.ai_number ?? "",
              fallback_number: fields.fallback_number ?? "",
            },
          ];
      const results = rows.map((r) => ({
        location: r.location ?? "",
        ...checkLineSetup(r),
      }));
      const worst = results.find((r) => r.result === "fail") ??
        results.find((r) => r.result === "warn") ??
        results[0] ?? {
          result: "warn" as const,
          message: "No phone numbers provided.",
          location: "",
        };
      runs.push({
        check_key: key,
        result: worst.result,
        message:
          worst.location && rows.length > 1 ? `${worst.location}: ${worst.message}` : worst.message,
        details: { rows: results },
      });
    }

    if (key === "privacy_page_live") {
      const [privacy, terms] = await Promise.all([
        checkUrlLive(fields.privacy_url ?? "", { mustContain: /privacy/i }),
        checkUrlLive(fields.terms_url ?? "", { mustContain: /terms|conditions/i }),
      ]);
      const passes = [privacy, terms].filter((r) => r.result === "pass").length;
      let result: CheckResult["result"] =
        passes === 2
          ? "pass"
          : passes === 1 || [privacy, terms].some((r) => r.result === "warn")
            ? "warn"
            : "fail";
      let message =
        result === "pass"
          ? "Privacy and Terms pages both load."
          : result === "warn"
            ? `Only part of this passed. Privacy: ${privacy.message} Terms: ${terms.message}`
            : `Your Privacy and Terms pages aren't loading. A2P requires these to be live. Privacy: ${privacy.message} Terms: ${terms.message}`;

      // Carriers want the pages on the business's own website.
      const own = new Set((ctx.clientDomains ?? []).map((d) => baseDomain(d)).filter(Boolean));
      const hosts = [fields.privacy_url, fields.terms_url].map((u) => baseDomain(u));
      const foreign = hosts.filter((h): h is string => Boolean(h) && own.size > 0 && !own.has(h));
      if (result !== "fail" && foreign.length > 0) {
        result = "fail";
        message = `These pages are on ${Array.from(new Set(foreign)).join(", ")}, not on your own website (${Array.from(own).join(", ")}). Carriers need the Privacy Policy and Terms on your own domain.`;
      } else if (
        result === "pass" &&
        own.size === 0 &&
        hosts[0] &&
        hosts[1] &&
        hosts[0] !== hosts[1]
      ) {
        result = "warn";
        message =
          "Privacy and Terms load, but they're on different websites. Check they're both yours.";
      }
      runs.push({
        check_key: key,
        result,
        message,
        details: { privacy, terms, own: Array.from(own) },
      });
    }

    if (key === "url_live") {
      const flat = Object.entries(fields).flatMap(([k, v]) =>
        v && v.trim().startsWith("[")
          ? parseGroup(v).flatMap((row) => Object.entries(row))
          : [[k, v] as [string, string]],
      );
      const urls = [
        ...flat.filter(([k, v]) => v && /(url|link)$/i.test(k)).map(([, v]) => v),
        ...(freeText.match(URL_IN_TEXT) ?? []),
      ];
      if (urls.length === 0) {
        runs.push({
          check_key: key,
          result: "warn",
          message: "No link was provided to check.",
          details: {},
        });
        continue;
      }
      const results = await Promise.all(urls.map((u) => checkUrlLive(u)));
      // A Google review link must point at Google; any page "loading" is not enough.
      if (fields.review_link) {
        const host = normalizeUrl(fields.review_link)?.hostname ?? "";
        const isGoogle = /(^|\.)(google\.[a-z.]+|g\.page|goo\.gl)$/i.test(host);
        const looksLikeReview =
          /writereview|\/review|placeid|g\.page\/r\/|maps\.app\.goo\.gl|g\.co\/kgs/i.test(
            fields.review_link,
          );
        if (!isGoogle || !looksLikeReview) {
          results.unshift({
            result: isGoogle ? "warn" : "fail",
            message: isGoogle
              ? "This is a Google link but not a review link. In your Google Business Profile, use 'Ask for reviews' to copy it."
              : "That isn't a Google review link. In your Google Business Profile, use 'Ask for reviews' to copy it.",
          });
        } else {
          results.push({
            result: "warn",
            message:
              "Google answers every link with 'OK', so open the review link once to check it shows your business.",
          });
        }
      }
      const worst =
        results.find((r) => r.result === "fail") ??
        results.find((r) => r.result === "warn") ??
        results[0];
      runs.push({
        check_key: key,
        result: worst.result,
        message: worst.message,
        details: { urls, results },
      });
    }
  }

  return runs;
}
