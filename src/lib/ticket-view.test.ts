import { describe, expect, it } from "vitest";
import {
  changeLines,
  clientThread,
  clientTicket,
  type EventRow,
  type TicketRow,
} from "./ticket-view";

const row: TicketRow = {
  id: "t1",
  client_id: "c1",
  number: 3,
  title: "New banner",
  details: "",
  links: [],
  wanted_by: null,
  kind: "request",
  changes: [],
  size: "large",
  status: "in_progress",
  queue_position: 7,
  started: true,
  estimate_days: 5,
  during_onboarding: false,
  created_by_name: "a@client.test",
  created_at: "2026-06-01T13:00:00Z",
  first_response_at: "2026-06-01T14:00:00Z",
  last_client_message_at: null,
  last_staff_message_at: "2026-06-01T14:00:00Z",
  closed_at: null,
};
const event = (id: number, type: EventRow["type"], to: string): EventRow => ({
  id,
  type,
  from_value: "2",
  to_value: to,
  actor_name: "Mahad",
  created_at: "2026-06-02T13:00:00Z",
});

describe("what a client gets about a request", () => {
  it("has exactly these fields, so a new staff field can't slip in", () => {
    expect(Object.keys(clientTicket(row)).sort()).toEqual([
      "canCancel",
      "canReorder",
      "cancelled",
      "createdAt",
      "duringOnboarding",
      "estimate",
      "group",
      "id",
      "number",
      "title",
      "wantedBy",
    ]);
  });
  it("never sends size, clocks or places in the queue", () => {
    const sent = JSON.stringify(clientTicket(row));
    for (const secret of ["large", "14:00", "in_progress", "first_response", "queue"])
      expect(sent).not.toContain(secret);
  });
  it("mentions an estimate change without staff names, and hides status moves", () => {
    const thread = clientThread(
      [],
      [
        event(1, "status", "in_progress"),
        event(2, "size", "large"),
        event(3, "order", "1"),
        event(4, "estimate", "5"),
      ],
      "u1",
    );
    expect(thread).toHaveLength(1);
    expect(JSON.stringify(thread)).toContain(
      "DABR updated the time estimate: about 5 business days",
    );
    expect(JSON.stringify(thread)).not.toContain("Mahad");
  });
  it("calls the platform by DABR's name in staff messages", () => {
    const [m] = clientThread(
      [
        {
          id: 1,
          from_staff: true,
          author_id: "s",
          author_name: "Mahad",
          body: "Done in GoHighLevel",
          created_at: row.created_at,
        },
      ],
      [],
      "u1",
    );
    expect(m).toMatchObject({ who: "dabr", body: "Done in the Dabr Platform" });
    expect(JSON.stringify(m)).not.toContain("Mahad");
  });
  it("lets clients move only what hasn't started", () => {
    expect(clientTicket(row).canReorder).toBe(false);
    expect(clientTicket({ ...row, status: "queued" }).canReorder).toBe(false);
    expect(clientTicket({ ...row, status: "queued", started: false }).canReorder).toBe(true);
  });
});

it("shows only what was filled in for a new service", () => {
  const [c] = changeLines(
    [
      {
        kind: "service",
        id: "s1",
        subject: "Beard trim",
        before: null,
        after: { name: "Beard trim", description: null, price_note: "$20", active: true },
      },
    ],
    new Map(),
  );
  expect(c.title).toBe("Beard trim: new service");
  expect(c.after).toEqual(["Name: Beard trim", "Price note: $20"]);
});
