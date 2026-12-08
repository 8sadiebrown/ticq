import { COMPANIES, type StoryDoc } from "../catalog";
import { linkHeadline, type NewsLink } from "../engine/explain";
import { normalizeHeadline } from "../engine/stories";
import { signalsFromText, type LiveEarning, type LiveNews } from "./map";

export type QuoteRow = {
  ticker: string;
  price: number;
  prev_close: number;
  volume: number;
  avg_volume: number;
  live?: boolean;
};

export type EarningRow = {
  ticker: string;
  when: string;
  status: string;
  epsActual: string | null;
  epsEstimate: string | null;
  guidance: string | null;
  summary: string;
  live?: boolean;
};

export type LiveSources = {
  quotes: "live" | "sample";
  headlines: "live" | "sample";
  earnings: "live" | "sample";
  charts: "sample";
  markets: "sample";
  calendar: "sample";
};

export const SAMPLE_SOURCES: LiveSources = {
  quotes: "sample",
  headlines: "sample",
  earnings: "sample",
  charts: "sample",
  markets: "sample",
  calendar: "sample",
};

export function applyQuotes(
  quotes: Record<string, QuoteRow>,
  live: Record<string, { price: number; prevClose: number } | null>,
): { quotes: Record<string, QuoteRow>; anyLive: boolean } {
  const next = { ...quotes };
  let anyLive = false;
  for (const [ticker, quote] of Object.entries(live)) {
    if (!quote || !next[ticker]) continue;
    next[ticker] = { ...next[ticker], price: quote.price, prev_close: quote.prevClose, live: true };
    anyLive = true;
  }
  return { quotes: next, anyLive };
}

export function displaySummary(headline: string, summary: string, source = "the wire"): string {
  const left = normalizeHeadline(headline);
  const right = normalizeHeadline(summary);
  if (!right || left === right) return `Live from ${source}. No separate summary was published.`;
  return summary.trim();
}

export function newsToStories(items: LiveNews[]): (StoryDoc & { publishedAt: string; live: true; links: NewsLink[] })[] {
  return items.map((item) => {
    const blurb = displaySummary(item.headline, item.summary, item.source);
    const text = `${item.headline}. ${item.summary}`;
    const links = linkHeadline(text, COMPANIES, { source: item.source, category: item.category });
    const named = links.filter((link) => link.kind === "direct").map((link) => link.ticker);
    const signals = signalsFromText(text, named);
    return {
      id: item.id,
      headline: item.headline,
      takeaway: blurb,
      meansForYou: "This headline is live from Finnhub. A direct link names the company. An indirect link is a theme that can reach a holding through costs, customers, or rates.",
      detail: blurb,
      source: item.source,
      sourceTier: 4,
      url: item.url,
      hoursAgo: 0,
      category: "news",
      regions: [],
      sectors: [],
      assetClasses: ["equities"],
      tickers: named,
      links,
      sentiment: signals.sentiment,
      horizon: "days",
      direct: links.filter((link) => link.kind === "direct").map((link) => ({
        ticker: link.ticker,
        returnShock: link.direction === "positive" ? 0.012 : -0.012,
        note: link.line,
      })),
      factors: signals.factors,
      publishedAt: item.publishedAt,
      live: true as const,
    };
  });
}

export function mergeEarnings<T extends EarningRow>(
  existing: T[],
  live: LiveEarning[],
  checked = false,
): { rows: (T & { live?: boolean })[]; anyLive: boolean } {
  if (!checked && live.length === 0) return { rows: existing, anyLive: false };
  const byTicker = new Map(live.map((row) => [row.ticker, row]));
  let anyLive = false;
  const rows = existing.map((row) => {
    const update = byTicker.get(row.ticker);
    if (!update) {
      if (!checked) return row;
      anyLive = true;
      return { ...row, when: "", status: "unannounced", epsActual: null, summary: "No date announced", live: true };
    }
    anyLive = true;
    byTicker.delete(row.ticker);
    const status = update.epsActual == null ? "upcoming" : update.epsEstimate != null && update.epsActual + 0.0001 < update.epsEstimate ? "miss" : "beat";
    return {
      ...row,
      when: update.when,
      status,
      epsActual: update.epsActual == null ? null : String(update.epsActual),
      epsEstimate: update.epsEstimate == null ? row.epsEstimate : String(update.epsEstimate),
      summary: "Live Finnhub earnings date. The written sample note is replaced by this line.",
      live: true,
    };
  });
  for (const update of byTicker.values()) {
    anyLive = true;
    rows.push({
      ticker: update.ticker,
      when: update.when,
      status: update.epsActual == null ? "upcoming" : "beat",
      epsActual: update.epsActual == null ? null : String(update.epsActual),
      epsEstimate: update.epsEstimate == null ? null : String(update.epsEstimate),
      guidance: null,
      summary: "Live Finnhub earnings date. No sample writeup for this name.",
      live: true,
    } as T);
  }
  return { rows, anyLive };
}
