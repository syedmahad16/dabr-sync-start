import { expect, it } from "vitest";
import { addEdit, withEdits, type DetailEdits } from "./detail-edits";

const id = "7b1c2c9e-7a7e-4c59-9f0e-2d1c4d1a1a11";
const svc = "7b1c2c9e-7a7e-4c59-9f0e-2d1c4d1a1a22";
const service = {
  name: "Cut",
  description: null,
  price_note: null,
  anything_else: null,
  active: true,
};
const none: DetailEdits = new Map();
const live = { locations: [], services: [{ id: svc, ...service }] };

it("shows edits on top without touching the live record", () => {
  let { edits } = addEdit(none, {
    kind: "location",
    id,
    value: { name: "North", timezone: "America/New_York" },
    expected: null,
  });
  ({ edits } = addEdit(edits, { kind: "location_services", id, value: [svc], expected: [] }));
  const shown = withEdits(live, edits);
  expect(shown.locations[0]).toMatchObject({ id, name: "North", serviceIds: [svc], hours: null });
  expect(live.locations).toEqual([]);
});

it("keeps the first live value, and drops an edit that is undone", () => {
  const edit = (name: string, was: string) => ({
    kind: "service" as const,
    id: svc,
    value: { ...service, name },
    expected: { ...service, name: was },
  });
  let { edits } = addEdit(none, edit("Trim", "Cut"));
  ({ edits } = addEdit(edits, edit("Shave", "Trim")));
  expect(edits.get(`service:${svc}`)?.expected).toMatchObject({ name: "Cut" });
  ({ edits } = addEdit(edits, edit("Cut", "Shave")));
  expect(edits.size).toBe(0);
});

it("refuses a value that breaks the rules", () => {
  const res = addEdit(none, { kind: "service", id: svc, value: { name: " " }, expected: null });
  expect(res.error).toBe("Give the service a name.");
  expect(res.edits.size).toBe(0);
});
