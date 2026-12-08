import "server-only";

import { all, get, run } from "./db";
import type { StoryDoc } from "./catalog";
import { getCompanyLive } from "./finnhub/client";
import { newsToStories } from "./finnhub/merge";

/** What a story needs to be read later, even after it has dropped out of the live feed. */
export type StorySnapshot = Pick<StoryDoc, "id" | "headline" | "takeaway" | "meansForYou" | "source" | "url" | "tickers" | "direct" | "factors" | "horizon" | "sentiment"> & {
  summary?: string;
  publishedAt?: string;
  live?: boolean;
};

export function snapshotOf(story: StoryDoc & { publishedAt?: string; live?: boolean }): StorySnapshot {
  return {
    id: story.id,
    headline: story.headline,
    summary: story.summary ?? "",
    takeaway: story.takeaway,
    meansForYou: story.meansForYou,
    source: story.source,
    url: story.url,
    tickers: story.tickers,
    direct: story.direct,
    factors: story.factors,
    horizon: story.horizon,
    sentiment: story.sentiment,
    publishedAt: story.publishedAt,
    live: Boolean(story.live),
  };
}

const EDITION = "edition";

/** Saves the day's brief stories once, so a past brief can still be opened and read. First save wins. */
export async function saveEdition(dateKey: string, stories: StorySnapshot[]): Promise<void> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || stories.length === 0) return;
  await run("insert into documents (kind, id, payload) values (?, ?, ?) on conflict(kind, id) do nothing", [
    EDITION,
    dateKey,
    JSON.stringify({ savedAt: new Date().toISOString(), stories }),
  ]);
}

export async function getEdition(dateKey: string): Promise<StorySnapshot[] | null> {
  const row = await get<{ payload: string }>("select payload from documents where kind = ? and id = ?", [EDITION, dateKey]);
  return row ? (JSON.parse(row.payload) as { stories: StorySnapshot[] }).stories : null;
}

export async function listEditionDates(limit = 30): Promise<string[]> {
  const rows = await all<{ id: string }>("select id from documents where kind = ? order by id desc limit ?", [EDITION, limit]);
  return rows.map((row) => row.id);
}

/**
 * Finds a story wherever it lives: today's feed, a company's news, a named past brief, or any recent past
 * brief. Returns null when it is gone everywhere.
 */
export async function findStory(
  id: string,
  current: (StoryDoc & { publishedAt?: string; live?: boolean })[],
  hints: { ticker?: string; date?: string } = {},
): Promise<StorySnapshot | null> {
  const now = current.find((story) => story.id === id);
  if (now) return snapshotOf(now);
  if (hints.ticker) {
    const live = await getCompanyLive(hints.ticker).catch(() => null);
    const item = live?.news.find((news) => news.id === id);
    if (item) return snapshotOf(newsToStories([item])[0]);
  }
  if (hints.date) {
    const found = (await getEdition(hints.date))?.find((story) => story.id === id);
    if (found) return found;
  }
  for (const date of await listEditionDates(14)) {
    const found = (await getEdition(date))?.find((story) => story.id === id);
    if (found) return found;
  }
  return null;
}
