import { composeSummary, similarity, tidy } from "./summaries/extract";

/**
 * Paywalled publishers a reader can say they subscribe to. Ticq never stores their passwords and never logs
 * in: it lists the publisher's public headlines and teaser (from the publisher's own RSS feed or public news
 * search), and "Read full article" opens the publisher's page in the reader's browser, where they are already
 * signed in. None of these come through Finnhub's feeds (which carry Reuters, CNBC, Yahoo, Benzinga, Seeking
 * Alpha, ChartMill and Fintel), so without a subscription they stay out of the brief.
 */
export type PaywalledSource = {
  id: string;
  name: string;
  /** Hosts whose articles belong to this publisher. */
  hosts: RegExp;
  /** Public headline feeds: the publisher's RSS, or a public news-search RSS limited to the site. */
  feeds: string[];
};

const bing = (query: string) => `https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss`;

export const PAYWALLED_SOURCES: PaywalledSource[] = [
  { id: "wsj", name: "The Wall Street Journal", hosts: /(^|\.)wsj\.com$/i, feeds: ["https://feeds.content.dowjones.io/public/rss/RSSMarketsMain", "https://feeds.content.dowjones.io/public/rss/WSJcomUSBusiness"] },
  { id: "bloomberg", name: "Bloomberg", hosts: /(^|\.)bloomberg\.com$/i, feeds: ["https://feeds.bloomberg.com/markets/news.rss"] },
  { id: "ft", name: "Financial Times", hosts: /(^|\.)ft\.com$/i, feeds: ["https://www.ft.com/markets?format=rss"] },
  { id: "barrons", name: "Barron's", hosts: /(^|\.)barrons\.com$/i, feeds: [bing("site:barrons.com stocks")] },
  { id: "economist", name: "The Economist", hosts: /(^|\.)economist\.com$/i, feeds: ["https://www.economist.com/finance-and-economics/rss.xml"] },
  { id: "nyt", name: "The New York Times", hosts: /(^|\.)nytimes\.com$/i, feeds: ["https://rss.nytimes.com/services/xml/rss/nyt/Business.xml"] },
  { id: "wapo", name: "The Washington Post", hosts: /(^|\.)washingtonpost\.com$/i, feeds: [bing("site:washingtonpost.com business economy")] },
  { id: "bi", name: "Business Insider", hosts: /(^|\.)businessinsider\.com$/i, feeds: ["https://feeds.businessinsider.com/custom/all"] },
  { id: "marketwatch", name: "MarketWatch", hosts: /(^|\.)marketwatch\.com$/i, feeds: ["https://feeds.content.dowjones.io/public/rss/mw_topstories"] },
];

export const SUBSCRIPTION_NOTE = "Ticq never asks for your passwords. Articles open in your browser or the publisher's app where you're already signed in.";

export function sourceById(id: string): PaywalledSource | undefined {
  return PAYWALLED_SOURCES.find((source) => source.id === id);
}

export function cleanSubscriptions(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  return [...new Set(ids.map(String).filter((id) => sourceById(id)))];
}

/** The paywalled publisher an article URL belongs to, if any. */
export function paywalledSourceOf(url: string | null | undefined): PaywalledSource | undefined {
  try {
    const host = new URL(url ?? "").hostname.replace(/^www\./, "");
    return PAYWALLED_SOURCES.find((source) => source.hosts.test(host));
  } catch {
    return undefined;
  }
}

export type FeedItem = { id: string; source: string; sourceName: string; headline: string; summary: string; url: string; publishedAt: string };

function field(item: string, name: string): string {
  const raw = item.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"))?.[1] ?? "";
  return raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim();
}

function hashId(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h.toString(36);
}

/** The teaser the publisher itself puts in its feed, trimmed to a few sentences. "" when it only repeats the headline. */
export function teaserSummary(headline: string, description: string): string {
  const text = tidy(tidy(description)).replace(/\s*(Continue reading|Read more|Keep reading)\b.*$/i, "").trim();
  if (!text) return "";
  const composed = composeSummary(headline, [text]);
  if (composed) return composed;
  const words = text.split(/\s+/).length;
  if (words < 8 || (similarity(text, headline) > 0.8 && words < 25)) return "";
  return words > 75 ? `${text.split(/\s+/).slice(0, 60).join(" ")}…` : text;
}

/** Headlines from one publisher feed (RSS 2.0 or a news-search RSS), only links on the publisher's own site. */
export function parseSourceFeed(xml: string, source: PaywalledSource, now = new Date()): FeedItem[] {
  const out: FeedItem[] = [];
  for (const item of xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? []) {
    const headline = tidy(field(item, "title"));
    let url = tidy(field(item, "link"));
    const wrapped = url.match(/[?&]url=([^&]+)/);
    if (wrapped) url = decodeURIComponent(wrapped[1]);
    if (!headline || !/^https?:\/\//.test(url)) continue;
    try {
      if (!source.hosts.test(new URL(url).hostname.replace(/^www\./, ""))) continue;
    } catch {
      continue;
    }
    const date = Date.parse(field(item, "pubDate") || field(item, "dc:date") || "");
    const publishedAt = Number.isNaN(date) ? now.toISOString() : new Date(Math.min(date, now.getTime())).toISOString();
    const clean = url.replace(/[?#].*$/, "");
    out.push({ id: `sub-${source.id}-${hashId(clean)}`, source: source.id, sourceName: source.name, headline, summary: teaserSummary(headline, field(item, "description")), url, publishedAt });
  }
  return out;
}
