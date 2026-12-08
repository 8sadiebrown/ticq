import "server-only";

import { getCompanyNews, getMetric, getProfile, getQuote } from "./finnhub/client";
import type { LiveNews } from "./finnhub/map";
import type { Filing } from "./engine/sec";
import { getFinancials, getSubmissions, lookupTicker, tickerMap, prepareSections, readSections, secBlocked, sectionsStale, type SectionDoc } from "./sec";
import { summarizeFiling } from "./filing-gemini";
import type { FeedItem } from "./subscriptions";

export type Research = Awaited<ReturnType<typeof loadResearch>>;

/** Everything the research page shows for one ticker. Reads caches first; SEC data is fetched at most daily. */
export async function loadResearch(rawTicker: string) {
  const ticker = rawTicker.trim().toUpperCase();
  const [entry, profile, quote, metric, news] = await Promise.all([
    lookupTicker(ticker).catch(() => null),
    getProfile(ticker).then((result) => result.value).catch(() => null),
    getQuote(ticker).then((result) => result.value).catch(() => null),
    getMetric(ticker).then((result) => result.value).catch(() => null),
    getCompanyNews(ticker).then((result) => result.value ?? []).catch(() => [] as LiveNews[]),
  ]);
  const [subs, fin] = entry ? await Promise.all([getSubmissions(entry.cik), getFinancials(entry.cik)]) : [null, null];
  const filings = subs?.value?.filings ?? [];
  const latest10K = filings.find((filing) => filing.form === "10-K" || filing.form === "20-F") ?? null;
  // The latest quarterly report, even when the annual report came after it (the fourth quarter is in the 10-K).
  const latest10Q = filings.find((filing) => filing.form === "10-Q") ?? null;
  const [sections10K, sections10Q] = await Promise.all([
    latest10K && latest10K.form === "10-K" ? readSections(latest10K.accession) : Promise.resolve(null),
    latest10Q ? readSections(latest10Q.accession) : Promise.resolve(null),
  ]);
  const mapAvailable = (await tickerMap().catch(() => [])).length > 0;
  const blocked = await secBlocked();
  return {
    ticker,
    entry,
    name: profile?.name || subs?.value?.name || entry?.name || ticker,
    profile,
    quote,
    metric,
    news,
    submissions: subs?.value ?? null,
    financials: fin?.value ?? null,
    filings,
    latest10K,
    latest10Q,
    sections10K,
    sections10Q,
    secMapAvailable: mapAvailable,
    secUnavailable: !mapAvailable || Boolean(entry && (!subs?.value || blocked)),
  };
}

/** Work done after the page is sent: extract the latest 10-K/10-Q sections, then summarize them (once each). */
export async function warmFilings(filings: (Filing | null)[], docs: (SectionDoc | null)[], company?: string): Promise<void> {
  for (let index = 0; index < filings.length; index++) {
    const filing = filings[index];
    if (!filing || filing.form === "20-F") continue;
    let doc = docs[index];
    if (!doc || sectionsStale(doc)) doc = (await prepareSections(filing, { company }).catch(() => null)) ?? doc;
    if (doc && !sectionsStale(doc) && doc.aiStatus === "pending") await summarizeFiling(doc.accession).catch(() => undefined);
  }
}

/** Publisher feed items that name the company or its ticker. */
export function matchingFeedItems(items: FeedItem[], ticker: string, name: string): FeedItem[] {
  const words = name.replace(/[,.]?\s+(inc|corp|corporation|co|company|ltd|plc|holdings|group|the)\b\.?/gi, "").split(/[\s,.]+/).filter(Boolean);
  // "Amazon.com, Inc." is "Amazon" in headlines; generic first words ("American", "First") keep the second word.
  const generic = /^(american|united|general|first|national|international|global|new|the)$/i;
  const short = words.length > 1 && generic.test(words[0]) ? `${words[0]} ${words[1]}` : (words[0] ?? "");
  const patterns = [new RegExp(`\\b${ticker.replace(/[.\-]/g, "\\$&")}\\b`)];
  if (short.length >= 3) patterns.push(new RegExp(`\\b${short.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i"));
  return items.filter((item) => patterns.some((pattern) => pattern.test(`${item.headline} ${item.summary}`)));
}
