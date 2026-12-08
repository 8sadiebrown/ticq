import { describe, expect, it } from "vitest";
import { normalizeTheme } from "./theme";

describe("normalizeTheme", () => {
  it("keeps the two explicit choices", () => {
    expect(normalizeTheme("light")).toBe("light");
    expect(normalizeTheme("dark")).toBe("dark");
  });
  it("treats anything else as follow-the-system", () => {
    expect(normalizeTheme("system")).toBe("system");
    expect(normalizeTheme("purple")).toBe("system");
    expect(normalizeTheme(null)).toBe("system");
    expect(normalizeTheme(undefined)).toBe("system");
  });
});
