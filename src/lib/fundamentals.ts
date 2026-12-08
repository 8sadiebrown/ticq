import "server-only";

import { COMPANIES } from "./catalog";
import { all, run } from "./db";
import { finnhubEnabled } from "./finnhub/client";
import { finnhubGet } from "./finnhub/http";
import { mapMetric } from "./finnhub/map";

/**
 * Screener fundamentals: market cap, P/E and dividend per share from Finnhub's free basic-financials endpoint,
 * one request per company, stored in the database for a day. The universe is the companies Ticq already knows
 * (the catalog), so the request count is bounded: at most one refresh pass of that list a day.
 */
/** Finnhub reports these ADRs' market cap in the home currency, not dollars, so no cap is shown for them. */
const NON_USD_CAP = new Set(["TSM"]);

export type Fundamentals = { ticker: string; marketCap: number | null; pe: number | null; dividendYield: number | null; annualDps: number | null; fetchedAt: string };

const KIND = "fund";
const MAX_AGE_MS = 24 * 3_600_000;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export const UNIVERSE: string[] = COMPANIES.map((company) => company.ticker);

export async function readFundamentals(): Promise<Record<string, Fundamentals>> {
  const rows = await all<{ id: string; payload: string }>("select id, payload from documents where kind = ?", [KIND]).catch(() => []);
  const out: Record<string, Fundamentals> = {};
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.payload) as Fundamentals;
      out[row.id] = NON_USD_CAP.has(row.id) ? { ...parsed, marketCap: null } : parsed;
    } catch {
      // skip a damaged row
    }
  }
  return out;
}

/** Fetch up to `max` companies that have no stored copy or an old one (oldest first). Returns how many were fetched. */
export async function refreshFundamentals(max = 12): Promise<{ fetched: number; stale: number }> {
  const token = process.env.FINNHUB_API_KEY;
  if (!finnhubEnabled() || !token) return { fetched: 0, stale: 0 };
  const stored = await readFundamentals();
  const now = Date.now();
  const due = UNIVERSE.filter((ticker) => !stored[ticker] || now - Date.parse(stored[ticker].fetchedAt) > MAX_AGE_MS).sort((a, b) => Date.parse(stored[a]?.fetchedAt ?? "1970-01-01") - Date.parse(stored[b]?.fetchedAt ?? "1970-01-01"));
  let fetched = 0;
  for (const ticker of due.slice(0, max)) {
    const result = await finnhubGet("stock/metric", { symbol: ticker, metric: "all" }, token, fetch, sleep);
    if (result.status === 429 || result.status === 403 || result.status === 401) break;
    const metric = mapMetric(result.json);
    if (!metric) continue;
    const row: Fundamentals = { ticker, marketCap: NON_USD_CAP.has(ticker) ? null : metric.marketCap, pe: metric.pe, dividendYield: metric.dividendYield, annualDps: metric.annualDps, fetchedAt: new Date().toISOString() };
    await run("insert into documents (kind, id, payload) values (?, ?, ?) on conflict(kind, id) do update set payload = excluded.payload", [KIND, ticker, JSON.stringify(row)]);
    fetched++;
  }
  return { fetched, stale: Math.max(0, due.length - fetched) };
}
