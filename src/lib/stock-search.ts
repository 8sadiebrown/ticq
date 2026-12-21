import "server-only";
import { validSymbol } from "./engine/series";
import { finnhubEnabled } from "./finnhub/client";
import { searchSec } from "./sec";

export type StockMatch = { ticker: string; name: string };

const cache = new Map<string, { at: number; rows: StockMatch[] }>();

function titleCase(value: string): string {
  if (value !== value.toUpperCase()) return value;
  return value.toLowerCase().replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

const plain = (value: string) => value.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

/** Finnhub symbol lookup, US listings only (no exchange suffixes like .TO), cached for a day per query. */
async function finnhubSearch(q: string): Promise<StockMatch[]> {
  const key = process.env.FINNHUB_API_KEY;
  if (!key || !finnhubEnabled()) return [];
  const hit = cache.get(q.toLowerCase());
  if (hit && Date.now() - hit.at < 86_400_000) return hit.rows;
  try {
    const response = await fetch(`https://finnhub.io/api/v1/search?q=${encodeURIComponent(q)}&exchange=US&token=${key}`, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) return [];
    const json = (await response.json()) as { result?: { symbol?: string; displaySymbol?: string; description?: string }[] };
    const rows = (json.result ?? [])
      .map((row) => ({ ticker: String(row.displaySymbol || row.symbol || "").toUpperCase(), name: titleCase(String(row.description || "")) }))
      .filter((row) => validSymbol(row.ticker) && (!row.ticker.includes(".") || /^[A-Z]+\.[A-Z]$/.test(row.ticker)));
    if (cache.size > 500) cache.clear();
    cache.set(q.toLowerCase(), { at: Date.now(), rows });
    return rows;
  } catch {
    return [];
  }
}

/**
 * Stocks and funds matching a ticker or company name: the SEC company list (cached) plus Finnhub's live
 * symbol lookup (covers ETFs such as SPY). Best matches first; falls back to whichever source answers.
 */
export async function searchStocks(q: string, limit = 8): Promise<StockMatch[]> {
  const query = q.trim();
  if (!query) return [];
  const [sec, live] = await Promise.all([searchSec(query, 12).catch(() => []), finnhubSearch(query)]);
  const upper = query.toUpperCase();
  const words = plain(query);
  const merged: StockMatch[] = [];
  const seen = new Set<string>();
  for (const row of [...sec.map((entry) => ({ ticker: entry.ticker.replace(/-/g, "."), name: titleCase(entry.name) })), ...live]) {
    if (seen.has(row.ticker)) continue;
    seen.add(row.ticker);
    merged.push(row);
  }
  const score = (row: StockMatch) => {
    const name = plain(row.name);
    if (row.ticker === upper) return 100;
    if (words && name === words) return 90;
    if (row.ticker.startsWith(upper) && !query.includes(" ")) return 70;
    if (words && name.startsWith(words)) return 60;
    if (words && name.split(" ").some((word) => word.startsWith(words))) return 40;
    return 10;
  };
  // Drop rows that merely contain the letters somewhere (e.g. Neuberger funds for "UBER") when real matches exist.
  const scored = merged.map((row, index) => ({ row, index, score: score(row) }));
  const strong = scored.filter((item) => item.score >= 40);
  return (strong.length ? strong : scored)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map(({ row }) => row);
}
