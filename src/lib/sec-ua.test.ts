import { describe, expect, it } from "vitest";
import { secUserAgent } from "./sec-ua";

describe("SEC User-Agent", () => {
  it("is built from SEC_CONTACT_EMAIL in SEC's 'name email' format", () => {
    expect(secUserAgent({ SEC_CONTACT_EMAIL: "person@example.com" })).toBe("Ticq person@example.com");
    expect(secUserAgent({ SEC_CONTACT_EMAIL: " person@example.com " })).toBe("Ticq person@example.com");
  });
  it("is null when the contact email is missing or malformed, so no undeclared request is sent", () => {
    expect(secUserAgent({})).toBeNull();
    expect(secUserAgent({ SEC_CONTACT_EMAIL: "not an email" })).toBeNull();
  });
});
