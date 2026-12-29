import { afterEach, describe, expect, it, vi } from "vitest";
import { checkLineSetup, checkSameNumber, checkUrlLive, runAutoChecks } from "@/server/auto-checks";

afterEach(() => vi.unstubAllGlobals());

describe("AI number and fallback", () => {
  it("fails when they are the same, however they are typed", () => {
    expect(checkSameNumber("(555) 010-1234", "+1 555-010-1234").result).toBe("fail");
  });

  it("passes when they differ, and warns when one is missing", () => {
    expect(checkSameNumber("555-010-1234", "555-010-9999").result).toBe("pass");
    expect(checkSameNumber("555-010-1234", "").result).toBe("warn");
  });

  it("fails when the fallback forwards back to the AI", () => {
    const line = { ai_number: "555-010-1234", fallback_number: "555-010-9999" };
    expect(checkLineSetup({ ...line, fallback_forwards: "Yes" }).result).toBe("fail");
    expect(checkLineSetup({ ...line, fallback_forwards: "No" }).result).toBe("pass");
  });

  it("one bad location fails the whole step and is named", async () => {
    const lines = JSON.stringify([
      { location: "Main St", ai_number: "5550101234", fallback_number: "5550109999" },
      { location: "Oak Ave", ai_number: "5550105678", fallback_number: "5550105678" },
    ]);
    const [run] = await runAutoChecks(["same_number"], { lines }, "");
    expect(run.result).toBe("fail");
    expect(run.message).toContain("Oak Ave");
  });
});

describe("checks on links", () => {
  it.each(["http://localhost:3000", "http://127.0.0.1", "http://192.168.1.1", "http://10.0.0.5"])(
    "never calls the internal address %s",
    async (url) => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      expect((await checkUrlLive(url)).result).toBe("fail");
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("passes a page that loads and fails one that is missing", async () => {
    vi.stubGlobal("fetch", async () => new Response("ok", { status: 200 }));
    expect((await checkUrlLive("example.com")).result).toBe("pass");
    vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
    expect((await checkUrlLive("example.com")).result).toBe("fail");
  });
});
