import { describe, expect, it } from "vitest";
import { ruleLabel } from "./alerts";

describe("ruleLabel", () => {
  it("uses the user's move threshold for the general move rule", () => {
    expect(ruleLabel({ kind: "pct_move", ticker: "*", threshold: 0.03 }, 0.05)).toContain("5%");
    expect(ruleLabel({ kind: "pct_move", ticker: "*", threshold: 0.03 }, 0.035)).toContain("3.5%");
  });
  it("reads like a sentence for every seeded rule kind", () => {
    expect(ruleLabel({ kind: "news_impact", ticker: "*" })).toMatch(/News that may matter/);
    expect(ruleLabel({ kind: "filing", ticker: "*", forms: "8-K,10-Q,4" })).toContain("8-K, 10-Q, 4");
    expect(ruleLabel({ kind: "earnings", ticker: "*" })).toMatch(/Earnings/);
    expect(ruleLabel({ kind: "price_above", ticker: "NVDA", threshold: 160 })).toBe("Price alert: NVDA reaches 160 or higher");
  });
  it("never shows a raw kind name for unknown kinds", () => {
    expect(ruleLabel({ kind: "rating_change", ticker: "AAPL" })).toBe("rating change: AAPL");
  });
});
