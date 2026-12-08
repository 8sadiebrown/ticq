import "server-only";

import { all, get, run } from "./db";
import { COMPANIES } from "./catalog";
import { relevantGeneralNews, type LiveNews } from "./finnhub/map";
import { newsToStories } from "./finnhub/merge";
import { BROWSER_UA } from "./summaries/fetcher";
import { cleanSubscriptions, PAYWALLED_SOURCES, parseSourceFeed, sourceById, type FeedItem } from "./subscriptions";

/**
 * Headlines from paywalled publishers a reader subscribes to. Feeds are fetched by the cron tick (and after a
 * page is sent when a cached feed is missing or old) and cached in documents (kind "pfeed"); pages only read
 * the cache. Only public metadata is kept: headline, the publisher's teaser, link, date. No article text.
 */

const SUBS = "subs";
const FEED = "pfeed";
const STALE_MS = 30 * 60_000;
const KEEP_HOURS = 48;

export async function getSubscriptions(userId: string): Promise<string[]> {
  const row = await get<{ payload: string }>("select payload from documents where kind = ? and id = ?", [SUBS, userId]).catch(() => undefined);
  return row ? cleanSubscriptions(JSON.parse(row.payload)) : [];
}

export async function setSubscriptions(userId: string, ids: string[]): Promise<void> {
  const clean = cleanSubscriptions(ids);
  await run("insert into documents (kind, id, payload) values (?, ?, ?) on conflict(kind, id) do update set payload = excluded.payload", [SUBS, userId, JSON.stringify(clean)]);
}

/** Every source at least one reader subscribes to. */
export async function subscribedSourcesAnyone(): Promise<string[]> {
  const rows = await all<{ payload: string }>("select payload from documents where kind = ?", [SUBS]).catch(() => []);
  return [...new Set(rows.flatMap((row) => cleanSubscriptions(JSON.parse(row.payload))))];
}

type FeedDoc = { fetchedAt: string; items: FeedItem[] };

export async function readFeeds(ids: string[]): Promise<{ items: FeedItem[]; stale: string[] }> {
  const wanted = cleanSubscriptions(ids);
  if (!wanted.length) return { items: [], stale: [] };
  const rows = await all<{ id: string; payload: string }>(
    `select id, payload from documents where kind = ? and id in (${wanted.map(() => "?").join(",")})`,
    [FEED, ...wanted],
  ).catch(() => []);
  const now = Date.now();
  const byId = new Map(rows.map((row) => [row.id, JSON.parse(row.payload) as FeedDoc]));
  const stale = wanted.filter((id) => {
    const doc = byId.get(id);
    return !doc || now - Date.parse(doc.fetchedAt) > STALE_MS;
  });
  return { items: [...byId.values()].flatMap((doc) => doc.items), stale };
}

async function fetchText(url: string, timeoutMs: number): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { redirect: "follow", signal: controller.signal, headers: { "user-agent": BROWSER_UA, accept: "application/rss+xml,application/xml,text/xml;q=0.9,*/*;q=0.5" } });
    if (!response.ok) return "";
    return (await response.text()).slice(0, 1_500_000);
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

/** Refreshes the cached headline feeds for these publishers. Never throws. */
export async function refreshFeeds(ids: string[], options: { deadlineMs?: number } = {}): Promise<{ refreshed: number; items: number }> {
  const deadline = Date.now() + (options.deadlineMs ?? 12_000);
  let refreshed = 0;
  let count = 0;
  await Promise.all(
    cleanSubscriptions(ids).map(async (id) => {
      const source = sourceById(id)!;
      const now = new Date();
      const texts = await Promise.all(source.feeds.map((url) => fetchText(url, Math.max(2000, Math.min(7000, deadline - Date.now())))));
      const seen = new Set<string>();
      const items = texts
        .flatMap((xml) => (xml ? parseSourceFeed(xml, source, now) : []))
        .filter((item) => now.getTime() - Date.parse(item.publishedAt) < KEEP_HOURS * 3_600_000)
        .filter((item) => !seen.has(item.id) && seen.add(item.id))
        .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
        .slice(0, 20);
      if (!items.length) return;
      await run("insert into documents (kind, id, payload) values (?, ?, ?) on conflict(kind, id) do update set payload = excluded.payload", [
        FEED,
        id,
        JSON.stringify({ fetchedAt: now.toISOString(), items } satisfies FeedDoc),
      ]);
      refreshed++;
      count += items.length;
    }),
  ).catch(() => undefined);
  return { refreshed, items: count };
}

/** Feed items as Ticq stories (business news only), marked as from a source the reader subscribes to. */
export function subscribedStories(items: FeedItem[], perSource = 4) {
  const news: LiveNews[] = items.map((item) => ({
    id: item.id,
    headline: item.headline,
    summary: item.summary || item.headline,
    url: item.url,
    source: item.sourceName,
    publishedAt: item.publishedAt,
    tickers: [],
    category: "general",
  }));
  const relevant = relevantGeneralNews(news, COMPANIES);
  const counts = new Map<string, number>();
  const picked = relevant
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
    .filter((item) => {
      const n = counts.get(item.source) ?? 0;
      if (n >= perSource) return false;
      counts.set(item.source, n + 1);
      return true;
    });
  return newsToStories(picked).map((story) => ({ ...story, subscribed: true as const }));
}

export const ALL_SOURCE_IDS = PAYWALLED_SOURCES.map((source) => source.id);
