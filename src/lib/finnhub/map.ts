import { isBusinessStory, matchThemes } from "../engine/explain";
import type { FactorId } from "../engine/impact";
import { inferSentiment } from "../engine/stories";
import { filingLabel } from "../format";

export type LiveQuote = { price: number; prevClose: number };

export function mapQuote(json: unknown): LiveQuote | null {
  if (!json || typeof json !== "object") return null;
  const row = json as { c?: unknown; pc?: unknown };
  const price = typeof row.c === "number" ? row.c : Number.NaN;
  const prevClose = typeof row.pc === "number" ? row.pc : Number.NaN;
  if (!(price > 0) || !(prevClose > 0)) return null;
  return { price, prevClose };
}

export type LiveProfile = { name: string; exchange: string; industry: string; marketCap: number | null };

export function mapProfile(json: unknown): LiveProfile | null {
  if (!json || typeof json !== "object") return null;
  const row = json as { name?: unknown; exchange?: unknown; finnhubIndustry?: unknown; marketCapitalization?: unknown };
  if (typeof row.name !== "string" || !row.name) return null;
  const millions = typeof row.marketCapitalization === "number" ? row.marketCapitalization : null;
  return {
    name: row.name,
    exchange: typeof row.exchange === "string" ? row.exchange : "",
    industry: typeof row.finnhubIndustry === "string" ? row.finnhubIndustry : "",
    marketCap: millions && millions > 0 ? millions * 1_000_000 : null,
  };
}

export type LiveMetric = { pe: number | null; dividendYield: number | null; marketCap: number | null; annualDps: number | null };

export function mapMetric(json: unknown): LiveMetric | null {
  if (!json || typeof json !== "object") return null;
  const metric = (json as { metric?: unknown }).metric;
  if (!metric || typeof metric !== "object") return null;
  const row = metric as { peBasicExclExtraTTM?: unknown; peTTM?: unknown; dividendYieldIndicatedAnnual?: unknown; marketCapitalization?: unknown; dividendPerShareAnnual?: unknown };
  const peRaw = typeof row.peBasicExclExtraTTM === "number" ? row.peBasicExclExtraTTM : row.peTTM;
  const pe = typeof peRaw === "number" && peRaw > 0 ? peRaw : null;
  const yieldPercent = typeof row.dividendYieldIndicatedAnnual === "number" ? row.dividendYieldIndicatedAnnual : null;
  const cap = typeof row.marketCapitalization === "number" && row.marketCapitalization > 0 ? row.marketCapitalization * 1_000_000 : null;
  const dps = typeof row.dividendPerShareAnnual === "number" && row.dividendPerShareAnnual >= 0 ? row.dividendPerShareAnnual : null;
  return { pe, dividendYield: yieldPercent !== null && yieldPercent >= 0 ? yieldPercent / 100 : null, marketCap: cap, annualDps: dps };
}

export type LiveNews = {
  id: string;
  headline: string;
  summary: string;
  url: string;
  source: string;
  publishedAt: string;
  tickers: string[];
  category?: string;
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function tickersMentioned(
  text: string,
  universe: { ticker: string; name: string }[],
  related: string[] = [],
): string[] {
  const found = new Set<string>();
  const symbols = new Set([...related.map((ticker) => ticker.toUpperCase()), ...universe.map((company) => company.ticker)]);
  for (const ticker of symbols) {
    if (new RegExp(`\\b${escapeRegExp(ticker)}\\b`).test(text)) found.add(ticker);
  }
  for (const company of universe) {
    const needles = [company.name];
    const first = company.name.split(/\s+/)[0] ?? "";
    if (company.name.includes(" ") && first.length >= 6) needles.push(first);
    for (const needle of needles) {
      if (needle.length < 4) continue;
      if (new RegExp(`\\b${escapeRegExp(needle)}\\b`, "i").test(text)) found.add(company.ticker);
    }
  }
  return [...found];
}

export function relevantGeneralNews(items: LiveNews[], universe: { ticker: string; name: string }[]): LiveNews[] {
  return items.flatMap((item) => {
    const body = `${item.headline} ${item.summary}`;
    if (!isBusinessStory({ text: body, category: item.category, source: item.source })) return [];
    return [{ ...item, tickers: tickersMentioned(body, universe, item.tickers) }];
  });
}

export const EARNINGS_LOOKAHEAD_DAYS = 90;

export function earningsWindow(now: Date, days = EARNINGS_LOOKAHEAD_DAYS): { from: string; to: string } {
  const iso = (date: Date) => date.toISOString().slice(0, 10);
  return {
    from: iso(new Date(now.getTime() - 86400000)),
    to: iso(new Date(now.getTime() + days * 86400000)),
  };
}

export function mapNewsList(json: unknown, limit = 20): LiveNews[] {
  if (!Array.isArray(json)) return [];
  const out: LiveNews[] = [];
  for (const row of json) {
    if (!row || typeof row !== "object") continue;
    const item = row as { id?: unknown; headline?: unknown; summary?: unknown; url?: unknown; source?: unknown; datetime?: unknown; related?: unknown; category?: unknown };
    if (typeof item.headline !== "string" || typeof item.url !== "string") continue;
    const related = typeof item.related === "string" ? item.related.split(",").map((ticker) => ticker.trim().toUpperCase()).filter(Boolean) : [];
    const id = typeof item.id === "number" ? `fh-${item.id}` : `fh-${item.url}`;
    out.push({
      id,
      headline: item.headline,
      summary: typeof item.summary === "string" && item.summary ? item.summary : item.headline,
      url: item.url,
      source: typeof item.source === "string" ? item.source : "Finnhub",
      publishedAt: typeof item.datetime === "number" ? new Date(item.datetime * 1000).toISOString() : new Date(0).toISOString(),
      tickers: related,
      category: typeof item.category === "string" ? item.category : undefined,
    });
    if (out.length >= limit) break;
  }
  return out;
}

export type LiveEarning = {
  ticker: string;
  when: string;
  epsActual: number | null;
  epsEstimate: number | null;
  hour: string;
};

export function mapEarningsCalendar(json: unknown, symbols: Set<string>): LiveEarning[] {
  if (!json || typeof json !== "object") return [];
  const rows = (json as { earningsCalendar?: unknown }).earningsCalendar;
  if (!Array.isArray(rows)) return [];
  const out: LiveEarning[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const item = row as { symbol?: unknown; date?: unknown; epsActual?: unknown; epsEstimate?: unknown; hour?: unknown };
    const ticker = typeof item.symbol === "string" ? item.symbol.toUpperCase() : "";
    if (!ticker || !symbols.has(ticker) || typeof item.date !== "string") continue;
    out.push({
      ticker,
      when: item.date,
      epsActual: typeof item.epsActual === "number" ? item.epsActual : null,
      epsEstimate: typeof item.epsEstimate === "number" ? item.epsEstimate : null,
      hour: typeof item.hour === "string" ? item.hour : "",
    });
  }
  return out;
}

export type LiveFiling = { form: string; filedAt: string; url: string; title: string };

export function mapFilings(json: unknown, limit = 6): LiveFiling[] {
  if (!Array.isArray(json)) return [];
  const out: LiveFiling[] = [];
  for (const row of json) {
    if (!row || typeof row !== "object") continue;
    const item = row as { form?: unknown; filedDate?: unknown; reportUrl?: unknown; filingUrl?: unknown };
    if (typeof item.form !== "string" || typeof item.filedDate !== "string") continue;
    const url = typeof item.reportUrl === "string" && item.reportUrl ? item.reportUrl : typeof item.filingUrl === "string" ? item.filingUrl : "";
    out.push({ form: item.form, filedAt: item.filedDate, url, title: filingLabel(item.form, item.filedDate) });
    if (out.length >= limit) break;
  }
  return out;
}

const THEME_NOTE: Partial<Record<string, string>> = {
  oil: "The headline is about oil.",
  rates: "The headline is about interest rates.",
  china: "The headline is about China.",
  usd: "The headline is about the US dollar.",
  inflation: "The headline is about inflation.",
  trade: "The headline is about trade policy.",
  market: "The headline is about the broad economy.",
};

export function signalsFromText(text: string, tickers: string[]): {
  direct: { ticker: string; returnShock: number; note: string }[];
  factors: { factor: FactorId; shock: number; note: string }[];
  sentiment: ReturnType<typeof inferSentiment>;
} {
  const factors: { factor: FactorId; shock: number; note: string }[] = [];
  const seen = new Set<string>();
  for (const theme of matchThemes(text)) {
    if (!theme.factor || seen.has(theme.factor)) continue;
    seen.add(theme.factor);
    factors.push({
      factor: theme.factor,
      shock: theme.driverUp ? 0.02 : -0.02,
      note: THEME_NOTE[theme.factor] ?? "The headline matches a market theme.",
    });
  }
  const named = tickers.filter((ticker) => new RegExp(`\\b${ticker}\\b`).test(text));
  let shock = 0;
  if (/\b(beat|surge|upgrade|raises guidance)\b/i.test(text)) shock = 0.012;
  else if (/\b(miss|downgrade|lawsuit|plunge|cuts guidance)\b/i.test(text)) shock = -0.012;
  const direct = shock === 0 ? [] : named.map((ticker) => ({ ticker, returnShock: shock, note: `${ticker} is named in this live headline.` }));
  return { direct, factors, sentiment: inferSentiment(text) };
}
