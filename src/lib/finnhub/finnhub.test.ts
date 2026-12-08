import { describe, expect, it } from "vitest";
import { createTtlCache } from "./cache";
import { finnhubGet, withBackoff } from "./http";
import { applyQuotes, displaySummary, mergeEarnings } from "./merge";
import { earningsWindow, mapFilings, mapNewsList, mapQuote, relevantGeneralNews, signalsFromText } from "./map";
import { filingLabel as formatFilingLabel } from "../format";

describe("Finnhub cache", () => {
  it("coalesces parallel loads and serves a fresh hit without another load", async () => {
    const time = 0;
    const cache = createTtlCache(() => time);
    let calls = 0;
    let release: (value: number) => void = () => {};
    const gate = new Promise<number>((resolve) => {
      release = resolve;
    });
    const first = cache.load("quote:AAPL", 1000, () => {
      calls += 1;
      return gate;
    });
    const second = cache.load("quote:AAPL", 1000, async () => {
      calls += 1;
      return 99;
    });
    release(10);
    const [a, b] = await Promise.all([first, second]);
    expect(calls).toBe(1);
    expect(a).toEqual({ value: 10, state: "fresh" });
    expect(b).toEqual({ value: 10, state: "coalesced" });
    const third = await cache.load("quote:AAPL", 1000, async () => {
      calls += 1;
      return 5;
    });
    expect(third).toEqual({ value: 10, state: "fresh" });
    expect(calls).toBe(1);
  });

  it("falls back to the last cached value when a later load fails", async () => {
    let time = 0;
    const cache = createTtlCache(() => time);
    await cache.load("quote:DAL", 1000, async () => 42);
    time = 5000;
    const fallback = await cache.load("quote:DAL", 1000, async () => null);
    expect(fallback).toEqual({ value: 42, state: "stale" });
  });
});

describe("Finnhub 429 backoff", () => {
  it("retries a 429 and then returns the successful body", async () => {
    const statuses = [429, 429, 200];
    const waits: number[] = [];
    const result = await withBackoff(
      async () => {
        const status = statuses.shift() ?? 500;
        return { status, json: status === 200 ? { c: 100, pc: 99 } : null, retryAfterMs: status === 429 ? 25 : undefined };
      },
      async (ms) => {
        waits.push(ms);
      },
    );
    expect(result).toEqual({ status: 200, json: { c: 100, pc: 99 }, attempts: 3 });
    expect(waits).toEqual([25, 25]);
  });

  it("returns 429 without throwing after the last attempt, and a cached quote still wins", async () => {
    let time = 0;
    const cache = createTtlCache(() => time);
    const token = "super-secret-finnhub-key";
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      if (calls === 1) {
        return new Response(JSON.stringify({ c: 180, pc: 175 }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response("slow down", { status: 429, headers: { "retry-after": "0" } });
    };
    const first = await cache.load("quote:AAPL", 1000, async () => {
      const result = await finnhubGet("quote", { symbol: "AAPL" }, token, fetchImpl, async () => {});
      expect(JSON.stringify(result)).not.toContain(token);
      return mapQuote(result.json);
    });
    expect(first.value).toEqual({ price: 180, prevClose: 175 });
    time = 10_000;
    const second = await cache.load("quote:AAPL", 1000, async () => {
      const result = await finnhubGet("quote", { symbol: "AAPL" }, token, fetchImpl, async () => {});
      expect(JSON.stringify(result)).not.toContain(token);
      if (result.status === 429) return null;
      return mapQuote(result.json);
    });
    expect(second).toEqual({ value: { price: 180, prevClose: 175 }, state: "stale" });
    expect(calls).toBeGreaterThan(1);
  });
});

describe("Finnhub mapping", () => {
  it("ignores a zero quote and names oil in a live headline", () => {
    expect(mapQuote({ c: 0, pc: 10 })).toBeNull();
    expect(mapNewsList([{ id: 7, headline: "OPEC cuts", summary: "Supply", url: "https://example.com/n", source: "Wire", datetime: 1_700_000_000, related: "xom" }])[0].tickers).toEqual(["XOM"]);
    const signals = signalsFromText("OPEC cuts crude supply", ["XOM"]);
    expect(signals.factors[0]?.factor).toBe("oil");
    expect(signals.direct).toEqual([]);
  });

  it("replaces only quotes that came back and merges an earnings date", () => {
    const quotes = applyQuotes(
      { AAPL: { ticker: "AAPL", price: 1, prev_close: 1, volume: 1, avg_volume: 1 }, DAL: { ticker: "DAL", price: 5, prev_close: 4, volume: 1, avg_volume: 1 } },
      { AAPL: { price: 200, prevClose: 190 }, DAL: null },
    );
    expect(quotes.anyLive).toBe(true);
    expect(quotes.quotes.AAPL.live).toBe(true);
    expect(quotes.quotes.AAPL.price).toBe(200);
    expect(quotes.quotes.DAL.price).toBe(5);
    expect(quotes.quotes.DAL.live).toBeUndefined();
    const extra = applyQuotes({}, { SHOP: { price: 120, prevClose: 118 } });
    expect(extra.quotes.SHOP).toMatchObject({ ticker: "SHOP", price: 120, prev_close: 118, live: true });
    const earnings = mergeEarnings(
      [{ ticker: "AAPL", when: "2020-01-01", status: "upcoming", epsActual: null, epsEstimate: "1", guidance: null, summary: "sample" }],
      [{ ticker: "AAPL", when: "2026-12-20", epsActual: null, epsEstimate: 2.2, hour: "amc" }],
    );
    expect(earnings.anyLive).toBe(true);
    expect(earnings.rows[0].when).toBe("2026-12-20");
    expect(earnings.rows[0].live).toBe(true);
  });

  it("drops a non-market headline even when Finnhub tags portfolio tickers", () => {
    const universe = [
      { ticker: "AAPL", name: "Apple" },
      { ticker: "CMG", name: "Chipotle" },
      { ticker: "NKE", name: "Nike" },
      { ticker: "NFLX", name: "Netflix" },
    ];
    const crime = mapNewsList([{ id: 1, headline: "Subway murder shocks the city", summary: "Police are searching for a suspect.", url: "https://example.com/crime", related: "AAPL,CMG,NKE,NFLX", category: "general" }]);
    expect(relevantGeneralNews(crime, universe)).toEqual([]);
    const apple = mapNewsList([{ id: 2, headline: "Apple raises guidance", summary: "The iPhone maker lifted its outlook.", url: "https://example.com/aapl", related: "AAPL" }]);
    expect(relevantGeneralNews(apple, universe)[0]?.tickers).toEqual(["AAPL"]);
    const fed = mapNewsList([{ id: 3, headline: "Fed holds rates", summary: "Powell wants more evidence.", url: "https://example.com/fed", related: "AAPL,NKE" }]);
    expect(relevantGeneralNews(fed, universe)[0]?.tickers).toEqual([]);
  });

  it("does not repeat a headline as its summary", () => {
    expect(displaySummary("Apple raises guidance", "Apple raises guidance")).toBe("");
    expect(displaySummary("Apple raises guidance", "The iPhone maker lifted its outlook.")).toBe("The iPhone maker lifted its outlook.");
  });

  it("formats a filing once and looks about 90 days ahead for earnings", () => {
    expect(formatFilingLabel("4", "2026-12-03 00:00:00")).toBe("Form 4 · Dec 3, 2026");
    expect(mapFilings([{ form: "4", filedDate: "2026-12-03 00:00:00", reportUrl: "https://example.com/4" }])[0]?.title).toBe("Form 4 · Dec 3, 2026");
    const window = earningsWindow(new Date("2026-12-08T15:00:00Z"));
    expect(window.to >= "2027-01-27").toBe(true);
    expect(window.from <= "2026-12-08").toBe(true);
  });

  it("keeps a sample earnings date only when the live call did not succeed", () => {
    const sample = [{ ticker: "AAPL", when: "2027-01-01", status: "upcoming", epsActual: null, epsEstimate: "1", guidance: null, summary: "sample" }];
    const missed = mergeEarnings(sample, [], false);
    expect(missed.rows[0].when).toBe("2027-01-01");
    expect(missed.anyLive).toBe(false);
    const empty = mergeEarnings(sample, [], true);
    expect(empty.rows[0].when).toBe("");
    expect(empty.rows[0].summary).toBe("No date announced");
    expect(empty.rows[0].live).toBe(true);
  });
});
