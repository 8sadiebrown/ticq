import "server-only";

import { COMPANIES } from "../catalog";
import { finnhubEnabled, getEarnings, getGeneralNews, getQuotes } from "./client";
import { relevantGeneralNews } from "./map";
import { readSummaries } from "../summaries/store";
import { withSampleSummaries } from "../summaries/sample";
import { applyQuotes, mergeEarnings, newsToStories, SAMPLE_SOURCES, type EarningRow, type LiveSources, type QuoteRow } from "./merge";

export async function overlayFinnhub<TStory extends { id: string; headline: string }, TEarning extends EarningRow>(input: {
  quotes: Record<string, QuoteRow>;
  stories: TStory[];
  earnings: TEarning[];
  symbols: string[];
}): Promise<{ quotes: Record<string, QuoteRow>; stories: (TStory & { live?: boolean })[]; earnings: (TEarning & { live?: boolean })[]; sources: LiveSources }> {
  if (!finnhubEnabled()) {
    return { quotes: input.quotes, stories: withSampleSummaries(input.stories), earnings: input.earnings, sources: SAMPLE_SOURCES };
  }
  try {
    const [quotes, news, earnings] = await Promise.all([getQuotes(input.symbols), getGeneralNews(), getEarnings(input.symbols)]);
    const applied = applyQuotes(input.quotes, quotes);
    const general = news.value ? relevantGeneralNews(news.value, COMPANIES) : [];
    const extracted = general.length ? await readSummaries(general.map((item) => item.id)) : {};
    const liveStories = general.length ? (newsToStories(general, extracted) as unknown as TStory[]) : [];
    const checked = earnings.value != null && earnings.state !== "miss";
    const mergedEarnings = mergeEarnings(input.earnings, earnings.value ?? [], checked);
    return {
      quotes: applied.quotes,
      stories: (liveStories.length ? [...liveStories, ...withSampleSummaries(input.stories)] : withSampleSummaries(input.stories)) as (TStory & { live?: boolean })[],
      earnings: mergedEarnings.rows,
      sources: {
        quotes: applied.anyLive ? "live" : "sample",
        headlines: liveStories.length ? "live" : "sample",
        earnings: mergedEarnings.anyLive ? "live" : "sample",
        charts: process.env.TWELVEDATA_API_KEY ? "live" : "sample",
        markets: "live",
        calendar: "sample",
      },
    };
  } catch {
    return { quotes: input.quotes, stories: withSampleSummaries(input.stories), earnings: input.earnings, sources: SAMPLE_SOURCES };
  }
}
