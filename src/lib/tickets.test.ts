import { describe, expect, it } from "vitest";
import { canMove, clientGroup, shifted, TICKET_STATUSES, type TicketStatus } from "./tickets";

const allowed = (who: "staff" | "client", kind?: "request" | "detail_change") =>
  TICKET_STATUSES.flatMap((a) =>
    TICKET_STATUSES.filter((b) => canMove(a, b, who, kind)).map((b) => `${a}>${b}`),
  );

describe("ticket moves", () => {
  it("lets staff make exactly these moves", () => {
    expect(allowed("staff")).toEqual([
      "submitted>queued",
      "submitted>waiting_on_client",
      "submitted>done",
      "submitted>cancelled",
      "queued>waiting_on_client",
      "queued>done",
      "queued>cancelled",
      "in_progress>queued",
      "in_progress>waiting_on_client",
      "in_progress>done",
      "in_progress>cancelled",
      "waiting_on_client>queued",
      "waiting_on_client>done",
      "waiting_on_client>cancelled",
      "done>queued",
    ]);
  });
  it("lets clients only take back what hasn't started", () => {
    expect(allowed("client")).toEqual(["submitted>cancelled", "queued>cancelled"]);
  });
  it("never reopens a finished detail change", () => {
    expect(allowed("staff", "detail_change")).not.toContain("done>queued");
  });
  it("puts every status in one of the client's groups", () => {
    const groups = (
      ["in_progress", "waiting_on_client", "submitted", "queued", "done"] as TicketStatus[]
    ).map(clientGroup);
    expect(groups).toEqual(["working", "waiting", "next", "next", "done"]);
  });
  it("shifts one place and ignores the ends", () => {
    expect(shifted(["a", "b", "c"], 2, -1)).toEqual(["a", "c", "b"]);
    expect(shifted(["a", "b"], 0, -1)).toEqual(["a", "b"]);
    expect(shifted(["a", "b"], 1, 1)).toEqual(["a", "b"]);
  });
});
