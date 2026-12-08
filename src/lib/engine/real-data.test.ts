import { describe, expect, it } from "vitest";
import { buildCalendar, fundTile, fredTile, FOMC_MEETINGS, SECTOR_FUNDS, FRED_BOARD } from "./board";
import { cleanClubName, makeCode, normalizeCode, rankMembers, CODE_ALPHABET } from "./clubs";
import { computeRisk, MIN_RETURNS } from "./risk";
import type { Bar } from "./series";

const bar = (t: string, close: number): Bar => ({ t, open: close, high: close, low: close, close, volume: 0 });
function days(n: number, f: (i: number) => number): Bar[] {
  return Array.from({ length: n }, (_, i) => bar(new Date(Date.UTC(2026, 0, 1) + i * 86400000).toISOString().slice(0, 10), f(i)));
}

describe("fund tiles", () => {
  it("computes the move from the previous close and shows nothing without a quote", () => {
    const spec = SECTOR_FUNDS[0];
    const tile = fundTile(spec, { price: 110, prevClose: 100 }, "Tech");
    expect(tile.changePct).toBeCloseTo(0.1);
    expect(fundTile(spec, null, "Tech").price).toBeNull();
  });
});

describe("economic calendar", () => {
  it("lists scheduled releases in the window and never invents dates", () => {
    const events = buildCalendar({ cpi: ["2026-12-10", "2027-06-01"], jobs: [] }, "2026-12-08");
    expect(events.some((event) => event.key.startsWith("cpi") && event.date === "2026-12-10")).toBe(true);
    expect(events.some((event) => event.date === "2027-06-01")).toBe(false);
    expect(events.some((event) => event.key.startsWith("jobs"))).toBe(false);
    expect(events.some((event) => /FOMC|Federal Reserve/i.test(event.title))).toBe(true);
  });
  it("has official FOMC dates in order", () => {
    const starts = FOMC_MEETINGS.map((meeting) => meeting.start);
    expect([...starts].sort()).toEqual(starts);
  });
});

describe("FRED tiles", () => {
  it("uses the latest observation and its date", () => {
    const spec = FRED_BOARD.find((row) => row.group === "fx")!;
    const tile = fredTile(spec, [{ date: "2026-12-03", value: 1.1 }, { date: "2026-12-04", value: 1.2 }]);
    expect(tile?.asOf).toBe("2026-12-04");
    expect(fredTile(spec, [])).toBeNull();
  });
});

describe("portfolio risk from real closes", () => {
  it("says why when history is short or missing", () => {
    const short = computeRisk([{ ticker: "AAA", shares: 1 }], { AAA: days(10, (i) => 100 + i) }, days(10, (i) => 50 + i));
    expect(short.ok).toBe(false);
    const missing = computeRisk([{ ticker: "AAA", shares: 1 }], {}, undefined);
    expect(missing.ok).toBe(false);
  });
  it("computes volatility and a beta of about 2 against a benchmark that moves half as much", () => {
    const n = MIN_RETURNS + 40;
    const bench = days(n, (i) => 100 * Math.exp(0.01 * Math.sin(i)));
    const asset = days(n, (i) => 100 * Math.exp(0.02 * Math.sin(i)));
    const result = computeRisk([{ ticker: "AAA", shares: 2 }], { AAA: asset }, bench);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.stats.beta).toBeGreaterThan(1.5);
      expect(result.stats.beta).toBeLessThan(2.5);
      expect(result.stats.vol).toBeGreaterThan(0);
    }
  });
  it("leaves beta empty without benchmark history", () => {
    const result = computeRisk([{ ticker: "AAA", shares: 1 }], { AAA: days(60, (i) => 100 + Math.sin(i)) }, undefined);
    expect(result.ok && result.stats.beta).toBe(null);
  });
});

describe("clubs", () => {
  it("makes readable codes and cleans input", () => {
    const code = makeCode((max) => max - 1);
    expect(code).toHaveLength(6);
    expect([...code].every((char) => CODE_ALPHABET.includes(char))).toBe(true);
    expect(normalizeCode(" ab-c 123 ")).toBe("ABC123");
    expect(cleanClubName("  North   Quad  ")).toBe("North Quad");
  });
  it("ranks by practice return since joining and lists unpriced members last", () => {
    const rows = rankMembers([
      { userId: "a", name: "Ana", startEquity: 10000, equity: 10200 },
      { userId: "b", name: "Ben", startEquity: 10000, equity: 10900 },
      { userId: "c", name: "Cy", startEquity: 10000, equity: null },
      { userId: "d", name: "Di", startEquity: 12000, equity: 11000 },
    ]);
    expect(rows.map((row) => row.name)).toEqual(["Ben", "Ana", "Di", "Cy"]);
    expect(rows[0].returnPct).toBeCloseTo(0.09);
    expect(rows[3].rank).toBeNull();
  });
});
