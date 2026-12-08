import { describe, expect, it } from "vitest";
import { asOfLabel, buildMacro, macroIsStale, parseObservations, yearOverYear } from "./macro";

const obs = (rows: [string, string][]) => parseObservations({ observations: rows.map(([date, value]) => ({ date, value })) });

describe("FRED parsing", () => {
  it("skips missing readings marked '.' and sorts oldest first", () => {
    const rows = obs([["2026-12-05", "4.9"], ["2026-12-04", "."], ["2026-12-03", "4.8"]]);
    expect(rows).toEqual([{ date: "2026-12-03", value: 4.8 }, { date: "2026-12-05", value: 4.9 }]);
    expect(parseObservations(null)).toEqual([]);
    expect(parseObservations({ observations: "x" })).toEqual([]);
  });
});

describe("CPI year over year", () => {
  const months = (values: Record<string, string>) => obs(Object.entries(values));
  it("compares the latest month with the same month a year earlier", () => {
    const rows = months({ "2025-08-01": "100", "2025-09-01": "100", "2026-08-01": "103", "2026-09-01": "104" });
    const result = yearOverYear(rows);
    expect(result?.asOf).toBe("2026-09-01");
    expect(result?.pct).toBeCloseTo(4);
    expect(result?.previousPct).toBeCloseTo(3);
  });
  it("skips a month whose year-ago reading is missing instead of guessing", () => {
    // FRED has no reading for Oct 2025, so Oct 2026 cannot be compared.
    const rows = months({ "2025-08-01": "100", "2025-09-01": "100", "2025-10-01": ".", "2026-08-01": "102", "2026-09-01": "103", "2026-10-01": "110" });
    const result = yearOverYear(rows);
    expect(result?.asOf).toBe("2026-09-01");
    expect(result?.pct).toBeCloseTo(3);
  });
  it("returns null without enough history", () => {
    expect(yearOverYear(months({ "2026-09-01": "103" }))).toBeNull();
  });
});

describe("macro snapshot", () => {
  it("builds items with as-of dates and changes, and leaves out series without data", () => {
    const snapshot = buildMacro(
      {
        DGS10: obs([["2026-12-04", "4.90"], ["2026-12-05", "5.01"]]),
        UNRATE: obs([["2026-10-01", "4.0"]]),
        CPIAUCSL: obs([["2025-09-01", "100"], ["2026-09-01", "103"]]),
      },
      "2026-12-08T12:00:00.000Z",
    );
    const ids = snapshot.items.map((item) => item.id);
    expect(ids).toEqual(["us10y", "cpi", "unemployment"]);
    const tenYear = snapshot.items.find((item) => item.id === "us10y");
    expect(tenYear).toMatchObject({ value: 5.01, asOf: "2026-12-05" });
    expect(tenYear?.change).toBeCloseTo(0.11);
    expect(snapshot.items.find((item) => item.id === "unemployment")?.change).toBeNull();
    expect(snapshot.items.find((item) => item.id === "cpi")?.value).toBeCloseTo(3);
    expect(snapshot.items.every((item) => item.explain.length > 20)).toBe(true);
  });
  it("labels dates by cadence and knows when it is stale", () => {
    expect(asOfLabel("2026-09-01", "monthly")).toBe("Sep 2026");
    expect(asOfLabel("2026-12-05", "daily")).toBe("Dec 5, 2026");
    const now = Date.parse("2026-12-08T12:00:00Z");
    expect(macroIsStale(null, now, 1000)).toBe(true);
    expect(macroIsStale({ fetchedAt: "2026-12-08T11:59:59Z", items: [] }, now, 60_000)).toBe(false);
    expect(macroIsStale({ fetchedAt: "2026-12-08T08:00:00Z", items: [] }, now, 60_000)).toBe(true);
  });
});
