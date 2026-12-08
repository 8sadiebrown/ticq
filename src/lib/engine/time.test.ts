import { describe, expect, it } from "vitest";
import { isMorningBriefDue, localDateKeyInZone, resolveTimeZone, zonedParts } from "./time";
import { longDate } from "../format";

describe("resolveTimeZone", () => {
  it("keeps valid IANA names", () => {
    expect(resolveTimeZone("America/New_York")).toBe("America/New_York");
    expect(resolveTimeZone("Asia/Kolkata")).toBe("Asia/Kolkata");
  });
  it("maps what people actually type", () => {
    expect(resolveTimeZone("New York")).toBe("America/New_York");
    expect(resolveTimeZone("  new york ")).toBe("America/New_York");
    expect(resolveTimeZone("EST")).toBe("America/New_York");
    expect(resolveTimeZone("Pacific")).toBe("America/Los_Angeles");
    expect(resolveTimeZone("Tokyo")).toBe("Asia/Tokyo");
    expect(resolveTimeZone("los angeles")).toBe("America/Los_Angeles");
  });
  it("falls back instead of throwing on junk", () => {
    expect(resolveTimeZone("not a place")).toBe("America/New_York");
    expect(resolveTimeZone("", "UTC")).toBe("UTC");
    expect(resolveTimeZone(null)).toBe("America/New_York");
  });
});

describe("a bad stored time zone never crashes the engine", () => {
  const when = new Date("2026-12-08T12:05:00Z");
  it("zonedParts, date keys, long dates and the 7am check survive 'New York'", () => {
    expect(zonedParts(when, "New York").hour).toBe(7);
    expect(localDateKeyInZone(when, "New York")).toBe("2026-12-08");
    expect(longDate(when, "New York")).toBe("Tuesday, December 8");
    expect(isMorningBriefDue(when, "New York")).toBe(true);
    expect(() => zonedParts(when, "garbage")).not.toThrow();
  });
});
