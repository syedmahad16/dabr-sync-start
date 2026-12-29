import { describe, expect, it } from "vitest";
import { planRequirements } from "@/lib/rulebook-engine";
import { tierChanges, tierSchema } from "@/lib/tiers";
import { seed } from "@/test/seed-data";

const tier = tierSchema.parse({
  name: "Receptionist",
  modules: ["voice_ai"],
  switches: { "booking.platform": "Mindbody", "ghl.meta_ads": "" },
  deliverables: ["AI receptionist"],
  not_included: ["Website"],
  active: true,
});

describe("tiers", () => {
  it("makes a full checklist without a document", () => {
    const { included } = planRequirements(
      seed.requirementTemplates,
      tier.modules,
      Object.entries(tier.switches).map(([fact_key, value]) => ({ fact_key, value })),
    );
    const keys = included.map((r) => r.template_key);
    expect(keys).toEqual(
      expect.arrayContaining([
        "core.scope_confirm",
        "voice.numbers",
        "a2p.registration_data",
        "booking.access",
      ]),
    );
    expect(keys.some((k) => k.startsWith("ghl.") || k.startsWith("web."))).toBe(false);
  });

  it("keeps prices away from clients", () => {
    const bad = { ...tier, deliverables: ["AI receptionist, $300/month"] };
    expect(tierSchema.safeParse(bad).success).toBe(false);
  });

  it("refuses modules and switches that don't exist", () => {
    expect(tierSchema.safeParse({ ...tier, modules: ["everything"] }).success).toBe(false);
    expect(tierSchema.safeParse({ ...tier, switches: { nope: "yes" } }).success).toBe(false);
  });

  it("lists exactly what staff changed", () => {
    expect(
      tierChanges(tier, {
        modules: ["voice_ai", "a2p"],
        switches: tier.switches,
        deliverables: tier.deliverables,
      }),
    ).toEqual([]);
    expect(
      tierChanges(tier, { modules: ["website"], switches: {}, deliverables: ["Landing page"] }),
    ).toEqual([
      "Added website",
      "Removed voice_ai",
      "Booking platform: Mindbody → not set",
      'Added "Landing page"',
      'Removed "AI receptionist"',
    ]);
  });
});
