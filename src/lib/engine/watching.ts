import type { FactorId } from "./impact";

/**
 * "Worth watching": 3–5 educational ideas grounded in today's stories. Each one names the story it comes from,
 * says in one line how that kind of news often reaches certain companies or sectors, and offers their tickers
 * to add to a watchlist. Wording stays educational ("often", "can", "worth watching"); never a recommendation.
 */

export type WatchStory = {
  id: string;
  headline: string;
  live?: boolean;
  impactScore?: number;
  factors: { factor: FactorId; shock: number }[];
  direct: { ticker: string }[];
  tickers?: string[];
};

export type WatchIdea = {
  id: string;
  title: string;
  why: string;
  tickers: string[];
  sector?: string;
  storyId: string;
  headline: string;
};

type Template = { title: (up: boolean) => string; why: (up: boolean) => string; tickers: (up: boolean) => string[]; sector: string };

const TEMPLATES: Partial<Record<FactorId, Template>> = {
  oil: {
    title: (up) => (up ? "Oil is pushing higher" : "Oil is easing"),
    why: (up) =>
      up
        ? "When oil rises, producers like XOM and CVX often benefit, while airlines like DAL can feel higher fuel costs."
        : "When oil falls, airlines like DAL often benefit from cheaper fuel, while producers like XOM and CVX can feel it.",
    tickers: (up) => (up ? ["XOM", "CVX", "DAL"] : ["DAL", "XOM", "CVX"]),
    sector: "Energy & airlines",
  },
  rates: {
    title: (up) => (up ? "Rate-cut hopes are fading" : "Rate-cut hopes are building"),
    why: (up) =>
      up
        ? "Banks like JPM can earn wider lending margins when rates stay high, while rate-sensitive growth stocks like NVDA and TSLA are worth tracking."
        : "Rate-sensitive growth stocks like NVDA and AMZN often respond to lower-rate expectations, while banks like JPM can see thinner lending margins.",
    tickers: (up) => (up ? ["JPM", "NVDA", "TSLA"] : ["NVDA", "AMZN", "JPM"]),
    sector: "Banks & growth stocks",
  },
  usd: {
    title: () => "The dollar is on the move",
    why: () => "Multinationals like AAPL, NKE and KO earn a lot abroad, so dollar moves can change how their overseas sales look once converted.",
    tickers: () => ["AAPL", "NKE", "KO"],
    sector: "Multinationals",
  },
  china: {
    title: () => "China is in the headlines",
    why: () => "Companies with big China sales, like AAPL, NKE and SBUX, can be affected by demand and policy news there.",
    tickers: () => ["AAPL", "NKE", "SBUX"],
    sector: "China-exposed brands",
  },
  inflation: {
    title: () => "Inflation is in focus",
    why: () => "Inflation news can shift rate expectations for the whole market, and restaurants like CMG feel food and wage costs directly.",
    tickers: () => ["CMG", "WMT"],
    sector: "Consumer",
  },
  trade: {
    title: () => "Trade policy is in the news",
    why: () => "Companies with global supply chains, like CAT and AAPL, can feel tariff changes in their costs and sales.",
    tickers: () => ["CAT", "AAPL"],
    sector: "Global manufacturers",
  },
};

function short(headline: string, max = 90): string {
  if (headline.length <= max) return headline;
  return `${headline.slice(0, headline.lastIndexOf(" ", max - 1))}…`;
}

export function worthWatching(input: {
  stories: WatchStory[];
  companies: Record<string, { name: string; sector?: string }>;
  limit?: number;
}): WatchIdea[] {
  const limit = input.limit ?? 5;
  const ranked = [...input.stories].sort((a, b) => Number(Boolean(b.live)) - Number(Boolean(a.live)) || (b.impactScore ?? 0) - (a.impactScore ?? 0));
  const ideas: WatchIdea[] = [];
  const usedFactors = new Set<string>();
  const usedTickers = new Set<string>();
  const known = (ticker: string) => Boolean(input.companies[ticker]);
  // Theme ideas first (one per theme), then company-specific stories.
  for (const story of ranked) {
    if (ideas.length >= limit) break;
    const factor = story.factors.find((item) => TEMPLATES[item.factor] && !usedFactors.has(item.factor));
    if (!factor) continue;
    const template = TEMPLATES[factor.factor]!;
    const up = factor.shock >= 0;
    const tickers = template.tickers(up).filter(known);
    if (!tickers.length) continue;
    usedFactors.add(factor.factor);
    ideas.push({ id: `${factor.factor}:${story.id}`, title: template.title(up), why: template.why(up), tickers, sector: template.sector, storyId: story.id, headline: short(story.headline) });
  }
  for (const story of ranked) {
    if (ideas.length >= limit) break;
    if (ideas.some((idea) => idea.storyId === story.id)) continue;
    const named = [...new Set([...story.direct.map((item) => item.ticker), ...(story.tickers ?? [])])].filter((ticker) => known(ticker) && !usedTickers.has(ticker));
    if (!named.length) continue;
    const ticker = named[0];
    usedTickers.add(ticker);
    const name = input.companies[ticker].name;
    ideas.push({
      id: `co:${ticker}:${story.id}`,
      title: `${name} is in the news`,
      why: `Company-specific headlines can move ${ticker} in the short run. Worth watching how the stock reacts.`,
      tickers: [ticker],
      storyId: story.id,
      headline: short(story.headline),
    });
  }
  return ideas;
}

export const WATCHING_NOTE = "Ideas to learn from and keep an eye on, not financial advice or a recommendation to buy or sell.";
