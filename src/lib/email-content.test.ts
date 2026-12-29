import { describe, expect, it } from "vitest";
import { buildEmail, type EmailItem } from "./email-content";

const item = (kind: EmailItem["kind"], title: string, path = "/requests/1"): EmailItem => ({
  kind,
  title,
  path,
  detail: "",
  client: "Happy Dogs",
});
const url = "https://portal.example.com";

describe("alert emails", () => {
  it("links to the exact item", () => {
    const e = buildEmail("client", [item("step_returned", "Your logo", "/portal/p1?step=s1")], url);
    expect(e.text).toContain("https://portal.example.com/portal/p1?step=s1");
    expect(e.subject).toBe("A step is back with you: Your logo");
  });
  it("puts a burst into one email", () => {
    const e = buildEmail(
      "staff",
      [item("ticket_new", "A", "/tickets/1"), item("ticket_new", "B", "/tickets/2")],
      url,
    );
    expect(e.subject).toBe("2 updates in the DABR portal");
    expect(e.text).toContain("New request from Happy Dogs: A");
    expect(e.text).toContain("New request from Happy Dogs: B");
  });
  it("doesn't say the same thing twice", () => {
    const e = buildEmail(
      "client",
      [item("ticket_message", "Banner"), item("ticket_waiting", "Banner")],
      url,
    );
    expect(e.subject).toBe("We need your answer to carry on: Banner");
    expect(e.text).not.toContain("New message");
  });
  it("never names the vendor to a client", () => {
    const e = buildEmail("client", [item("ticket_done", "Fix the GoHighLevel form in GHL")], url);
    expect(JSON.stringify(e)).not.toMatch(/ghl|highlevel/i);
  });
  it("can't be broken by what someone typed", () => {
    const e = buildEmail(
      "staff",
      [item("ticket_new", "Hi\r\nBcc: x@y.z <script>alert(1)</script>")],
      url,
    );
    expect(e.subject).not.toMatch(/[\r\n]/);
    expect(e.html).not.toContain("<script>");
  });
});
