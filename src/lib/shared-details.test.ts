import { describe, expect, it } from "vitest";
import { hoursSchema, type Hours } from "@/lib/business-details";
import {
  hoursToText,
  matchLocation,
  mergeKnown,
  parseHoursText,
  parseTimezoneText,
  planDetails,
  planIsEmpty,
  prefillShared,
  timezoneToText,
  typedDetails,
} from "@/lib/shared-details";

const group = (rows: unknown) => JSON.stringify(rows);

describe("reading typed hours", () => {
  it("reads the examples we show clients", () => {
    const r = parseHoursText("Mon–Fri 9am–7pm, Sat 10am–4pm, Sun closed")!;
    expect(r.weekly.fri).toEqual([{ open: "09:00", close: "19:00" }]);
    expect(r.weekly.sat).toEqual([{ open: "10:00", close: "16:00" }]);
    expect(r.weekly.sun).toEqual([]);
    expect(r.notMentioned).toEqual([]);
  });

  it.each([
    ["Monday to Friday: 8:30 a.m. to 5 p.m.", "08:30", "17:00"],
    ["Mon, Tue & Wed 08:30-17:00", "08:30", "17:00"],
    ["weekdays 8:30am until 5pm", "08:30", "17:00"],
    ["Daily 8:30AM - 5PM", "08:30", "17:00"],
  ])("reads: %s", (text, open, close) =>
    expect(parseHoursText(text)?.weekly.mon).toEqual([{ open, close }]),
  );

  it("reads split days, late nights and 24 hours", () => {
    expect(parseHoursText("Mon 9am-noon, 2pm-6pm")?.weekly.mon).toHaveLength(2);
    expect(parseHoursText("Fri 6pm to 2am")?.weekly.fri).toEqual([
      { open: "18:00", close: "02:00" },
    ]);
    expect(parseHoursText("Open 24/7")?.weekly.sun).toEqual([{ open: "00:00", close: "24:00" }]);
  });

  it("says which days weren't mentioned", () => {
    expect(parseHoursText("Mon-Fri 9am-5pm")?.notMentioned).toEqual(["sat", "sun"]);
  });

  it.each([
    "9-5",
    "Mon-Fri 9-5",
    "Mon-Fri 9-5pm",
    "Mon-Fri 9am-5pm, weekends by appointment",
    "Mon-Fri 9am-5pm except holidays",
    "Mon-Fri 9am-5pm, Fri 9am-3pm",
    "Summer hours: Mon 9am-5pm",
    "same as the other one",
    "",
  ])("doesn't guess: %j", (text) => expect(parseHoursText(text)).toBeNull());

  it("reads back exactly what it writes", () => {
    const { weekly } = hoursSchema.parse({
      weekly: {
        mon: [
          { open: "09:00", close: "12:00" },
          { open: "13:30", close: "18:00" },
        ],
        tue: [{ open: "00:00", close: "24:00" }],
        wed: [],
        thu: [{ open: "12:00", close: "00:00" }],
        fri: [{ open: "18:00", close: "02:00" }],
        sat: [{ open: "10:00", close: "16:00" }],
        sun: [{ open: "10:00", close: "16:00" }],
      },
      closures: [],
    });
    expect(parseHoursText(hoursToText(weekly))?.weekly).toEqual(weekly);
  });
});

describe("time zones", () => {
  it("reads common wording and writes it back", () => {
    for (const t of ["US Eastern", "EST", "eastern time", "America/New_York"])
      expect(parseTimezoneText(t)).toBe("America/New_York");
    expect(parseTimezoneText(timezoneToText("America/Phoenix"))).toBe("America/Phoenix");
    expect(parseTimezoneText("same as New Jersey")).toBeNull();
  });
});

describe("matching locations", () => {
  const onRecord = [
    { id: "main", name: "Main Street" },
    { id: "oak", name: "Oak Avenue" },
  ];
  it("knows Main St is Main Street", () => {
    for (const n of ["Main St", "main st.", "Main Street", "The Main Street"])
      expect(matchLocation(n, onRecord)).toEqual({ status: "match", id: "main" });
  });
  it("asks when it's only similar, and doesn't when it's different", () => {
    expect(matchLocation("Main St Downtown", onRecord)).toMatchObject({ status: "unclear" });
    expect(matchLocation("", onRecord)).toMatchObject({ status: "unclear" });
    expect(matchLocation("Elm Street", onRecord)).toEqual({ status: "new" });
  });
});

describe("onboarding and the shared record", () => {
  const hours: Hours = {
    weekly: parseHoursText("Mon-Fri 9am-5pm")!.weekly,
    closures: [{ date: "2026-12-25", note: "" }],
  };
  const record = {
    locations: [{ id: "main", name: "Main Street", timezone: "America/New_York", hours }],
    services: [{ id: "cut", name: "Haircut", price_note: "$40" }],
  };
  const typed = (hoursText: string, location = "Main St") =>
    typedDetails("voice.business_hours", {
      hours: group([{ location, timezone: "US Eastern", hours: hoursText }]),
    });

  it("asks nothing when the answer matches the record", () => {
    expect(planDetails(typed("Mon to Fri 9am to 5pm"), record).locations).toEqual([]);
  });

  it("brings up different or unreadable hours", () => {
    expect(planDetails(typed("Mon-Fri 9am-6pm"), record).locations[0]).toMatchObject({
      match: { status: "match", id: "main" },
      weekly: { mon: [{ open: "09:00", close: "18:00" }] },
    });
    expect(planDetails(typed("9 to 5ish"), record).locations[0].weekly).toBeNull();
  });

  it("brings up a new service and a changed price, not an unchanged one", () => {
    const services = typedDetails("chat.knowledge_base", {
      services: group([
        { name: "haircut", price: "$40" },
        { name: "Haircut", price: "$45" },
        { name: "Color", price: "$90" },
      ]),
    });
    expect(planDetails(services, record).services.map((s) => [s.name, s.id])).toEqual([
      ["Haircut", "cut"],
      ["Color", null],
    ]);
  });

  it("types each hour and service once: other steps are filled in", () => {
    const known = mergeKnown({ locations: [], services: [] }, [
      typed("Mon-Fri 9am-5pm", "Main St"),
      typed("Mon-Fri 9am-5pm", "Main Street"),
      typed("Daily 10am-4pm", "Oak Ave"),
    ]);
    expect(known.locations.map((l) => l.name)).toEqual(["Main St", "Oak Ave"]);
    const chat = JSON.parse(prefillShared("chat.hours_and_handoff", known).hours);
    expect(chat[1]).toEqual({
      location: "Oak Ave",
      timezone: "US Eastern",
      hours: "Daily 10am-4pm",
    });
    expect(JSON.parse(prefillShared("voice.numbers", known).lines)).toHaveLength(2);
    expect(JSON.parse(prefillShared("booking.ids", known).locations)[0]).toEqual({
      location: "Main St",
    });
  });

  it("the record wins over an earlier answer", () => {
    const known = mergeKnown(
      {
        locations: [{ name: "Main Street", timezone: "US Eastern", hours: "Mon: 8am to 4pm" }],
        services: [],
      },
      [typed("Mon-Fri 9am-5pm")],
    );
    expect(known.locations).toHaveLength(1);
    expect(known.locations[0].hours).toBe("Mon: 8am to 4pm");
  });
});

describe("the services and locations steps", () => {
  const { weekly } = parseHoursText("Mon-Fri 9am-5pm")!;
  const hours = { weekly, closures: [{ date: "2026-12-25", note: "" }] };
  const step = typedDetails("biz.locations", {
    locations: group([
      { location: "Main St", timezone: "US Eastern", hours: JSON.stringify(hours), services: "" },
      {
        location: "Oak Ave",
        timezone: "US Eastern",
        hours: JSON.stringify(hours),
        services: "Haircut",
        phone: "555-010-1234",
      },
    ]),
  });
  const services = [
    { id: "a", name: "Haircut", price_note: null },
    { id: "b", name: "Color", price_note: null },
  ];

  it("offers everything unless the client unticked something", () => {
    const plan = planDetails(step, { locations: [], services });
    expect(plan.locations.map((l) => l.serviceIds)).toEqual([["a", "b"], ["a"]]);
    expect(plan.locations[1].phone).toBe("555-010-1234");
    expect(plan.locations[0].closures).toEqual(hours.closures);
  });

  it("points out services that aren't on record yet", () => {
    const plan = planDetails(step, { locations: [], services: [services[1]] });
    expect(plan.locations[1].unknownServices).toEqual(["Haircut"]);
  });

  it("asks nothing once the record matches", () => {
    const base = { timezone: "America/New_York", hours, address: null };
    const plan = planDetails(step, {
      services,
      locations: [
        { ...base, id: "1", name: "Main Street", phone: null, serviceIds: ["a", "b"] },
        { ...base, id: "2", name: "Oak Avenue", phone: "555-010-1234", serviceIds: ["a"] },
      ],
    });
    expect(planIsEmpty(plan)).toBe(true);
  });

  it("saves voice and languages only when they change", () => {
    const on = { locations: [], services: [], settings: { voice: null, languages: ["English"] } };
    const voice = (v: string) => planDetails(typedDetails("voice.voice_choice", { voice: v }), on);
    expect(voice("You pick for me").settings).toBeNull();
    expect(voice("Emma").settings).toEqual({ voice: "Emma" });
    expect(
      planDetails(typedDetails("biz.languages", { languages: "English\nSpanish" }), on).settings,
    ).toEqual({ languages: ["English", "Spanish"] });
  });
});
