import "server-only";

import { createTtlCache, TTL, type LoadResult } from "./cache";
import { finnhubGet } from "./http";
import { earningsWindow, mapEarningsCalendar, mapFilings, mapMetric, mapNewsList, mapProfile, mapQuote, type LiveEarning, type LiveFiling, type LiveMetric, type LiveNews, type LiveProfile, type LiveQuote } from "./map";

const cache = createTtlCache();
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function finnhubEnabled(): boolean {
  return Boolean(process.env.FINNHUB_API_KEY);
}

function token(): string | null {
  const value = process.env.FINNHUB_API_KEY;
  return value && value.length > 0 ? value : null;
}

async function cached<T>(key: string, ttlMs: number, path: string, params: Record<string, string>, map: (json: unknown) => T | null): Promise<LoadResult<T>> {
  const keyToken = token();
  if (!keyToken) return { value: null, state: "miss" };
  return cache.load(key, ttlMs, async () => {
    const result = await finnhubGet(path, params, keyToken, fetch, sleep);
    if (result.status === 429 || result.status === 403 || result.status === 401 || result.status === 0) return null;
    return map(result.json);
  });
}

export async function getQuote(symbol: string): Promise<LoadResult<LiveQuote>> {
  const ticker = symbol.toUpperCase();
  return cached(`quote:${ticker}`, TTL.quoteMs, "quote", { symbol: ticker }, mapQuote);
}

export async function getQuotes(symbols: string[]): Promise<Record<string, LiveQuote | null>> {
  const unique = [...new Set(symbols.map((symbol) => symbol.toUpperCase()).filter(Boolean))];
  const out: Record<string, LiveQuote | null> = {};
  const queue = unique.slice();
  const workers = Array.from({ length: Math.min(4, queue.length) }, async () => {
    while (queue.length) {
      const symbol = queue.shift();
      if (!symbol) return;
      const result = await getQuote(symbol);
      out[symbol] = result.value;
    }
  });
  await Promise.all(workers);
  return out;
}

export async function getGeneralNews(): Promise<LoadResult<LiveNews[]>> {
  return cached("news:general", TTL.newsMs, "news", { category: "general" }, (json) => mapNewsList(json, 15));
}

export async function getCompanyNews(symbol: string): Promise<LoadResult<LiveNews[]>> {
  const ticker = symbol.toUpperCase();
  const to = new Date();
  // The last 30 days, newest first: the company page shows the first few, the research page more.
  const from = new Date(to.getTime() - 30 * 86400000);
  const iso = (date: Date) => date.toISOString().slice(0, 10);
  return cached(`news30:${ticker}`, TTL.newsMs, "company-news", { symbol: ticker, from: iso(from), to: iso(to) }, (json) => mapNewsList(json, 40));
}

export async function getProfile(symbol: string): Promise<LoadResult<LiveProfile>> {
  const ticker = symbol.toUpperCase();
  return cached(`profile:${ticker}`, TTL.profileMs, "stock/profile2", { symbol: ticker }, mapProfile);
}

export async function getMetric(symbol: string): Promise<LoadResult<LiveMetric>> {
  const ticker = symbol.toUpperCase();
  return cached(`metric:${ticker}`, TTL.profileMs, "stock/metric", { symbol: ticker, metric: "all" }, mapMetric);
}

export async function getEarnings(symbols: string[]): Promise<LoadResult<LiveEarning[]>> {
  const wanted = new Set(symbols.map((symbol) => symbol.toUpperCase()));
  const window = earningsWindow(new Date());
  const key = `earnings:${window.from}:${window.to}:${[...wanted].sort().join(",")}`;
  return cached(key, TTL.earningsMs, "calendar/earnings", { from: window.from, to: window.to }, (json) => mapEarningsCalendar(json, wanted));
}

export async function getFilings(symbol: string): Promise<LoadResult<LiveFiling[]>> {
  const ticker = symbol.toUpperCase();
  return cached(`filings:${ticker}`, TTL.profileMs, "stock/filings", { symbol: ticker }, (json) => mapFilings(json));
}

export async function getCompanyLive(symbol: string): Promise<{
  profile: LiveProfile | null;
  metric: LiveMetric | null;
  news: LiveNews[];
  filings: LiveFiling[];
} | null> {
  if (!finnhubEnabled()) return null;
  const [profile, metric, news, filings] = await Promise.all([getProfile(symbol), getMetric(symbol), getCompanyNews(symbol), getFilings(symbol)]);
  return { profile: profile.value, metric: metric.value, news: news.value ?? [], filings: filings.value ?? [] };
}
