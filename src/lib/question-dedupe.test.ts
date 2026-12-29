import { describe, expect, it } from "vitest";
import {
  coveredFromRequirements,
  dedupeQuestions,
  isCoveredByPreset,
} from "@/lib/question-dedupe";

const checklist = coveredFromRequirements([
  {
    template_key: "a2p.registration_data",
    title: "Business details for text-message (A2P) registration",
    module: "a2p",
    owner: "client",
  },
]);

describe("isCoveredByPreset", () => {
  it("catches a question the checklist already asks", () => {
    expect(isCoveredByPreset({ title: "What is your EIN / tax ID?" }, checklist)).toBe(true);
  });

  it("lets a new question through", () => {
    expect(isCoveredByPreset({ title: "Which colours should the van wrap use?" }, checklist)).toBe(
      false,
    );
  });
});

describe("dedupeQuestions", () => {
  it("merges two wordings of the same question and keeps different ones", () => {
    const result = dedupeQuestions([
      { title: "Who should get new lead alerts?" },
      { title: "Who should get the new lead alerts" },
      { title: "Which brands of furnace do you service?" },
    ]);
    expect(result).toHaveLength(2);
  });
});
