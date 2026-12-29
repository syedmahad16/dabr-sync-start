import { describe, expect, it } from "vitest";
import { looksLikeSecret } from "@/lib/secret-check";

describe("looksLikeSecret", () => {
  it.each([
    "my password is Hunter22!",
    "pw: abc12345",
    "the code is 482913",
    "4111 1111 1111 1111",
    "123-45-6789",
  ])("blocks: %s", (text) => expect(looksLikeSecret(text)).toBe(true));

  it.each([
    "I forgot my password, what do I do?",
    "Call me on (555) 010-1234 after 5pm",
    "We are open 9 to 5, Monday to Friday",
  ])("allows: %s", (text) => expect(looksLikeSecret(text)).toBe(false));
});
