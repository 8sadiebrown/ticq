import { COMPANIES, type StoryDoc } from "../catalog";
import { isBusinessStory, linkHeadline, storyExplainer, type NewsLink } from "../engine/explain";
import { sameText, stripSourceSuffix } from "../copy";
import { trimSummary, weakSummary } from "../summaries/extract";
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
  quotes: "live" | "unavailable";
  headlines: "live" | "unavailable";
  earnings: "live" | "unavailable";
  charts: "live" | "unavailable";
  markets: "live" | "unavailable";
  calendar: "live" | "unavailable";
};

export const UNAVAILABLE_SOURCES: LiveSources = {
  quotes: "unavailable",
  headlines: "unavailable",
  earnings: "unavailable",
  charts: "unavailable",
  markets: "unavailable",
  calendar: "unavailable",
};

export function applyQuotes(
  quotes: Record<string, QuoteRow>,
  live: Record<string, { price: number; prevClose: number } | null>,
): { quotes: Record<string, QuoteRow>; anyLive: boolean } {
  const next = { ...quotes };
  let anyLive = false;
  for (const [ticker, quote] of Object.entries(live)) {
    if (!quote) continue;
    // A holding outside the sample universe (any ticker a reader types in) still gets its live price.
    const base = next[ticker] ?? { ticker, price: quote.price, prev_close: quote.prevClose, volume: 0, avg_volume: 0 };
    next[ticker] = { ...base, price: quote.price, prev_close: quote.prevClose, live: true };
    anyLive = true;
  }
  return { quotes: next, anyLive };
}

/** The publisher's summary, or "" when there is none or it only repeats the headline. Never a placeholder. */
export function displaySummary(headline: string, summary: string): string {
  const left = normalizeHeadline(headline);
  const right = normalizeHeadline(summary);
  if (!right || left === right || sameText(headline, summary)) return "";
  return summary.trim();
}

/**
 * The summary a story shows: the feed's own when it is a real one (trimmed to a few sentences), otherwise the
 * summary Ticq extracted from the article (cached by story id), otherwise "". Never a headline restated.
 */
export function storySummary(item: Pick<LiveNews, "id" | "headline" | "summary" | "source">, extracted: Record<string, string> = {}): string {
  const headline = stripSourceSuffix(item.headline, item.source);
  if (!weakSummary(headline, item.summary, item.source)) {
    const feed = displaySummary(headline, item.summary);
    return trimSummary(headline, feed) || feed;
  }
  return extracted[item.id] ?? "";
}

export function newsToStories(items: LiveNews[], extracted: Record<string, string> = {}): (StoryDoc & { publishedAt: string; live: true; links: NewsLink[] })[] {
  return items.map((item) => {
    const headline = stripSourceSuffix(item.headline, item.source);
    const summary = storySummary(item, extracted);
    // Impact links come from the headline and the feed's own summary only, so a fetched article summary
    // (which often mentions China, oil, rates in passing) does not attach unrelated holdings.
    const text = `${headline}. ${displaySummary(headline, item.summary)}`;
    const links = linkHeadline(text, COMPANIES, { source: item.source, category: item.category });
    const named = links.filter((link) => link.kind === "direct").map((link) => link.ticker);
    // A crime or sports headline that happens to mention China or oil is not a market story; give it no impact path.
    const business = isBusinessStory({ text, category: item.category, source: item.source });
    const signals = business ? signalsFromText(text, named) : { direct: [], factors: [], sentiment: "neutral" as const };
    return {
      id: item.id,
      headline,
      summary,
      // Ticq's own "why it matters" line; the facts live in `summary`.
      takeaway: business ? storyExplainer(text, links, { category: item.category, source: item.source }) : "",
      meansForYou: "",
      detail: "",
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
      summary: "",
      live: true,
    };
  });
  for (const update of byTicker.values()) {
    anyLive = true;
    rows.push({
      ticker: update.ticker,
      when: update.when,
      status: update.epsActual == null ? "upcoming" : update.epsEstimate != null && update.epsActual + 0.0001 < update.epsEstimate ? "miss" : "beat",
      epsActual: update.epsActual == null ? null : String(update.epsActual),
      epsEstimate: update.epsEstimate == null ? null : String(update.epsEstimate),
      guidance: null,
      summary: "",
      live: true,
    } as T);
  }
  return { rows, anyLive };
}
