import { describe, expect, it } from "vitest";
import { afterRateLimit, emptyBudget, isFresh, lastCloseAt, LIMITS, parseRange, parseTimeSeries, rangeChange, reserve, seriesFor, sliceForRange, validSymbol, type Bar } from "./series";

const daily = (n: number): Bar[] =>
  Array.from({ length: n }, (_, i) => {
    const date = new Date(Date.UTC(2026, 0, 1) + i * 86400000).toISOString().slice(0, 10);
    return { t: date, open: 100 + i, high: 101 + i, low: 99 + i, close: 100 + i, volume: 10 };
  });

describe("Twelve Data parsing", () => {
  it("turns newest-first string rows into ascending numeric bars and drops bad rows", () => {
    const parsed = parseTimeSeries({
      status: "ok",
      values: [
        { datetime: "2026-12-05", open: "11", high: "12", low: "10", close: "11.5", volume: "500" },
        { datetime: "2026-12-04", open: "10", high: "11", low: "9", close: "10.5", volume: "400" },
        { datetime: "2026-12-03", open: "0", high: "x", low: "9", close: "10.5", volume: "400" },
      ],
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.bars.map((bar) => bar.t)).toEqual(["2026-12-04", "2026-12-05"]);
      expect(parsed.bars[1].close).toBe(11.5);
    }
  });
  it("reports provider errors with their code and never produces bars", () => {
    expect(parseTimeSeries({ code: 429, message: "You have run out of API credits for the current minute.", status: "error" })).toMatchObject({ ok: false, code: 429 });
    expect(parseTimeSeries({ values: [] })).toMatchObject({ ok: false });
    expect(parseTimeSeries(null)).toMatchObject({ ok: false });
  });
});

describe("ranges", () => {
  it("serves 1M, 6M and 1Y from one daily series", () => {
    expect(seriesFor("1M")).toBe("daily");
    expect(seriesFor("6M")).toBe("daily");
    expect(seriesFor("1Y")).toBe("daily");
    expect(seriesFor("1D")).toBe("d5");
    expect(seriesFor("1W")).toBe("w30");
    expect(parseRange("nope")).toBe("6M");
    expect(parseRange("1w")).toBe("1W");
  });
  it("cuts each range from the series", () => {
    const bars = daily(300);
    expect(sliceForRange("1M", bars)).toHaveLength(22);
    expect(sliceForRange("6M", bars)).toHaveLength(126);
    expect(sliceForRange("1Y", bars)).toHaveLength(252);
    expect(sliceForRange("1M", daily(5))).toHaveLength(5);
  });
  it("keeps the last session for 1D and the last five sessions for 1W", () => {
    const bars: Bar[] = [];
    for (const day of ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-07", "2026-12-08"]) {
      for (const time of ["09:30:00", "10:00:00"]) bars.push({ t: `${day} ${time}`, open: 1, high: 2, low: 1, close: 2, volume: 1 });
    }
    expect(sliceForRange("1D", bars)).toHaveLength(2);
    expect(sliceForRange("1W", bars)).toHaveLength(10);
    expect(sliceForRange("1D", [])).toEqual([]);
  });
  it("measures the change over the shown bars", () => {
    const change = rangeChange([{ t: "2026-01-01", open: 1, high: 1, low: 1, close: 100, volume: 0 }, { t: "2026-01-02", open: 1, high: 1, low: 1, close: 110, volume: 0 }]);
    expect(change?.pct).toBeCloseTo(0.1);
    expect(rangeChange([])).toBeNull();
  });
  it("validates ticker symbols", () => {
    expect(validSymbol("AAPL")).toBe(true);
    expect(validSymbol("BRK.B")).toBe(true);
    expect(validSymbol("a b")).toBe(false);
    expect(validSymbol("")).toBe(false);
    expect(validSymbol("X".repeat(20))).toBe(false);
  });
});

describe("freshness", () => {
  // Tue 2026-12-08 10:00 ET (market open) = 15:00Z; Tue after close 18:00 ET = 23:00Z; Sat 2026-12-05 noon ET = 17:00Z.
  const open = Date.parse("2026-12-08T15:00:00Z");
  const evening = Date.parse("2026-12-08T23:00:00Z");
  const saturday = Date.parse("2026-12-05T17:00:00Z");
  it("finds the latest close", () => {
    expect(lastCloseAt(new Date(evening)).toISOString()).toBe("2026-12-08T21:05:00.000Z");
    expect(lastCloseAt(new Date(open)).toISOString()).toBe("2026-12-07T21:05:00.000Z");
    expect(lastCloseAt(new Date(saturday)).toISOString()).toBe("2026-12-04T21:05:00.000Z");
  });
  it("keeps intraday series fresh for minutes while open", () => {
    expect(isFresh("d5", open - 2 * 60_000, open)).toBe(true);
    expect(isFresh("d5", open - 4 * 60_000, open)).toBe(false);
    expect(isFresh("w30", open - 10 * 60_000, open)).toBe(true);
    expect(isFresh("w30", open - 20 * 60_000, open)).toBe(false);
  });
  it("keeps daily bars fresh until the next close once the close is in them", () => {
    const fetchedAfterClose = Date.parse("2026-12-08T22:00:00Z");
    expect(isFresh("daily", fetchedAfterClose, evening)).toBe(true);
    expect(isFresh("daily", fetchedAfterClose, Date.parse("2026-12-09T13:00:00Z"))).toBe(true);
    expect(isFresh("daily", fetchedAfterClose, Date.parse("2026-12-09T23:00:00Z"))).toBe(false);
    expect(isFresh("daily", Date.parse("2026-12-08T20:00:00Z"), evening)).toBe(false);
    expect(isFresh("d5", Date.parse("2026-12-04T22:00:00Z"), saturday)).toBe(true);
    expect(isFresh("d5", Date.parse("2026-12-04T18:00:00Z"), saturday)).toBe(false);
  });
});

describe("request budget", () => {
  const now = Date.parse("2026-12-08T15:00:10Z");
  it("allows the per-minute limit, then waits for the next minute", () => {
    let state = emptyBudget(now);
    for (let i = 0; i < LIMITS.perMinute; i++) {
      const result = reserve(state, now);
      expect(result.ok).toBe(true);
      if (result.ok) state = result.state;
    }
    const denied = reserve(state, now);
    expect(denied).toMatchObject({ ok: false, reason: "minute" });
    const later = reserve(state, now + 60_000);
    expect(later.ok).toBe(true);
    // The plan allows 8 a minute and 800 a day; we stay under both.
    expect(LIMITS.perMinute).toBeLessThan(8);
    expect(LIMITS.perDay).toBeLessThan(800);
  });
  it("stops at the daily limit and resets at 00:00 UTC", () => {
    const state = { ...emptyBudget(now), dayUsed: LIMITS.perDay };
    expect(reserve(state, now)).toMatchObject({ ok: false, reason: "day", retryAt: Date.parse("2026-12-09T00:00:00Z") });
    expect(reserve(state, Date.parse("2026-12-09T00:00:05Z")).ok).toBe(true);
  });
  it("backs off after a rate-limit error, doubling up to fifteen minutes", () => {
    let state = emptyBudget(now);
    state = afterRateLimit(state, now, "run out of API credits for the current minute");
    expect(state.blockedUntil).toBe(now + 65_000);
    expect(reserve(state, now + 30_000)).toMatchObject({ ok: false, reason: "backoff" });
    expect(reserve(state, now + 66_000).ok).toBe(true);
    for (let i = 0; i < 8; i++) state = afterRateLimit(state, now, "minute");
    expect(state.blockedUntil).toBe(now + 15 * 60_000);
    const daily = afterRateLimit(emptyBudget(now), now, "You have run out of API credits for the day");
    expect(daily.blockedUntil).toBe(Date.parse("2026-12-09T00:00:00Z"));
  });
});
