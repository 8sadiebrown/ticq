import "server-only";

import { COMPANIES } from "../catalog";
import { run } from "../db";
import { finnhubEnabled, getEarnings, getGeneralNews, getQuotes } from "./client";
import { relevantGeneralNews } from "./map";
import { readSummaries } from "../summaries/store";
import { applyQuotes, mergeEarnings, newsToStories, UNAVAILABLE_SOURCES, type EarningRow, type LiveSources, type QuoteRow } from "./merge";

/** Keeps the last real quote for each ticker, so a rate-limited provider shows the last known price instead of nothing. */
async function rememberQuotes(live: Record<string, { price: number; prevClose: number } | null>): Promise<void> {
  for (const [ticker, quote] of Object.entries(live)) {
    if (!quote) continue;
    await run(
      "insert into quotes (ticker, price, prev_close, volume, avg_volume) values (?, ?, ?, 0, 0) on conflict(ticker) do update set price = excluded.price, prev_close = excluded.prev_close",
      [ticker, quote.price, quote.prevClose],
    ).catch(() => undefined);
  }
}

/**
 * Live data only. Quotes are the last stored real quote overlaid with a fresh one; stories are real headlines;
 * earnings are real calendar rows. Anything the provider cannot supply is left out, never filled in.
 */
type LiveStory = ReturnType<typeof newsToStories>[number];

export async function overlayFinnhub(input: {
  quotes: Record<string, QuoteRow>;
  earnings?: EarningRow[];
  symbols: string[];
}): Promise<{ quotes: Record<string, QuoteRow>; stories: LiveStory[]; earnings: (EarningRow & { live?: boolean })[]; sources: LiveSources }> {
  if (!finnhubEnabled()) {
    return { quotes: input.quotes, stories: [], earnings: [], sources: UNAVAILABLE_SOURCES };
  }
  try {
    const [quotes, news, earnings] = await Promise.all([getQuotes(input.symbols), getGeneralNews(), getEarnings(input.symbols)]);
    const applied = applyQuotes(input.quotes, quotes);
    await rememberQuotes(quotes);
    const general = news.value ? relevantGeneralNews(news.value, COMPANIES) : [];
    const extracted = general.length ? await readSummaries(general.map((item) => item.id)) : {};
    const liveStories = general.length ? newsToStories(general, extracted) : [];
    const checked = earnings.value != null && earnings.state !== "miss";
    const mergedEarnings = mergeEarnings(input.earnings ?? [], earnings.value ?? [], checked);
    return {
      quotes: applied.quotes,
      stories: liveStories,
      earnings: mergedEarnings.rows,
      sources: {
        quotes: applied.anyLive ? "live" : "unavailable",
        headlines: liveStories.length ? "live" : "unavailable",
        earnings: mergedEarnings.anyLive ? "live" : "unavailable",
        charts: process.env.TWELVEDATA_API_KEY ? "live" : "unavailable",
        markets: "live",
        calendar: "live",
      },
    };
  } catch {
    return { quotes: input.quotes, stories: [], earnings: [], sources: UNAVAILABLE_SOURCES };
  }
}
