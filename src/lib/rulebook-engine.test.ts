import { afterEach, describe, expect, it, vi } from "vitest";
import {
  evaluateCondition,
  planRequirements,
  resolveActiveModules,
  type ConfirmedFact,
} from "@/lib/rulebook-engine";
import { seed } from "@/test/seed-data";

const plan = (modules: string[], facts: Record<string, string> = {}) => {
  const confirmed: ConfirmedFact[] = Object.entries(facts).map(([fact_key, value]) => ({
    fact_key,
    value,
  }));
  const { included, skipped } = planRequirements(seed.requirementTemplates, modules, confirmed);
  return { included, skipped, keys: included.map((r) => r.template_key) };
};

afterEach(() => vi.restoreAllMocks());

describe("modules that bring in other modules", () => {
  it.each(["voice_ai", "ai_chat", "ghl_buildout"])("%s adds A2P", (sold) => {
    expect(resolveActiveModules([sold])).toContain("a2p");
    expect(plan([sold]).keys).toContain("a2p.registration_data");
  });

  it("website adds domain, and doesn't add A2P", () => {
    const active = resolveActiveModules(["website"]);
    expect(active).toContain("domain");
    expect(active).not.toContain("a2p");
    expect(plan(["website"]).keys).toContain("domain.access");
  });

  it("core steps are always included", () => {
    expect(plan([]).keys.filter((k) => !k.startsWith("core."))).toEqual([]);
    expect(plan([]).keys).toContain("core.scope_confirm");
  });
});

describe("AI text assistant", () => {
  it("gets its five chat steps and no voice steps", () => {
    const { keys } = plan(["ai_chat"]);
    expect(keys.filter((k) => k.startsWith("chat."))).toHaveLength(5);
    expect(keys.filter((k) => k.startsWith("voice."))).toEqual([]);
  });

  it("voice AI gets no chat steps", () => {
    const { keys } = plan(["voice_ai"]);
    expect(keys).toContain("voice.numbers");
    expect(keys.filter((k) => k.startsWith("chat."))).toEqual([]);
  });
});

describe("skipped steps", () => {
  it("always carry a reason, and are never also included", () => {
    const { skipped, keys } = plan(["voice_ai", "ghl_buildout", "website", "booking"], {
      "booking.platform": "GHL",
      "ghl.integration_source": "Housecall Pro",
      "ghl.review_funnel": "no",
    });
    expect(skipped.length).toBeGreaterThan(0);
    for (const s of skipped) {
      expect(s.reason.trim(), s.template_key).not.toBe("");
      expect(keys).not.toContain(s.template_key);
    }
  });

  it("the brand name step is covered by the A2P business details step", () => {
    const { skipped } = plan(["voice_ai"]);
    expect(skipped.find((s) => s.template_key === "a2p.dba_confirmed")?.reason).toMatch(
      /business details/i,
    );
  });
});

describe("conditions", () => {
  it("includes a step whose condition isn't recognised, instead of dropping it", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(evaluateCondition("something new", new Set(), new Map())).toBe(true);
    expect(warn).toHaveBeenCalledOnce();
  });

  it("asks for the current website only when there is one", () => {
    expect(plan(["website"], { "website.has_current": "yes" }).keys).toContain(
      "web.current_site_access",
    );
    expect(plan(["website"], { "website.has_current": "no" }).keys).not.toContain(
      "web.current_site_access",
    );
  });

  it("DABR publishes the policy pages when DABR builds the website", () => {
    const owner = (modules: string[]) =>
      plan(modules).included.find((r) => r.template_key === "a2p.policy_pages_live")?.owner;
    expect(owner(["voice_ai"])).toBe("client");
    expect(owner(["voice_ai", "website"])).toBe("internal");
  });
});

describe("nothing is asked twice", () => {
  it("new projects get the shared steps, not the older ones that repeated them", () => {
    const { keys, included } = plan(["voice_ai", "ai_chat"]);
    expect(keys).toEqual(
      expect.arrayContaining(["biz.services", "biz.locations", "biz.languages"]),
    );
    for (const old of [
      "voice.business_hours",
      "voice.knowledge_base",
      "chat.hours_and_handoff",
      "chat.knowledge_base",
    ])
      expect(keys).not.toContain(old);
    expect(included.find((r) => r.template_key === "biz.services")?.blocks).toBe("voice");
  });

  it("a website-only client isn't asked about the AI", () => {
    expect(plan(["website"]).keys.filter((k) => /^(biz|voice|chat)\./.test(k))).toEqual([]);
  });

  it("a receptionist-only client gets no marketing steps", () => {
    expect(plan(["voice_ai"]).keys.filter((k) => /^(ghl|web|payments)\./.test(k))).toEqual([]);
  });
});
