import "server-only";

import { all, database } from "../db";
import { realUrl, stripSourceSuffix } from "../copy";
import { weakSummary } from "./extract";
import { findSummary, type SummaryResult } from "./fetcher";

/**
 * Article summaries, cached in Turso (documents kind "summary", id = story id) so each article is fetched
 * once. Pages only read this cache; fetching happens in the cron tick and in after() callbacks, never
 * while a page renders.
 */

const KIND = "summary";
const RETRY_AFTER_MS = 3 * 3_600_000;
const MAX_ATTEMPTS = 3;
const STALE_PENDING_MS = 2 * 60_000;

export type SummaryRecord = Partial<SummaryResult> & {
  url: string;
  headline: string;
  status: "pending" | "done";
  attempts: number;
  fetchedAt: string;
};

export type SummaryCandidate = { id: string; url: string; headline: string; source?: string; summary?: string };

/** Cached summaries by story id (only the ones that found real text). One query. */
export async function readSummaries(ids: string[]): Promise<Record<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))].slice(0, 200);
  if (!unique.length) return {};
  try {
    const rows = await all<{ id: string; payload: string }>(
      `select id, payload from documents where kind = ? and id in (${unique.map(() => "?").join(",")})`,
      [KIND, ...unique],
    );
    const out: Record<string, string> = {};
    for (const row of rows) {
      const record = JSON.parse(row.payload) as SummaryRecord;
      if (record.summary) out[row.id] = record.summary;
    }
    return out;
  } catch {
    return {};
  }
}

/** Stories whose feed summary is missing, a repeat of the headline, or a short teaser. */
export function needsSummary(item: SummaryCandidate): boolean {
  if (!realUrl(item.url)) return false;
  return weakSummary(stripSourceSuffix(item.headline, item.source), item.summary ?? "", item.source);
}

/** Takes the job for one story so two servers never fetch the same article. */
async function claim(item: SummaryCandidate, now: Date): Promise<number | null> {
  const db = database();
  const fresh: SummaryRecord = { url: item.url, headline: item.headline, status: "pending", attempts: 1, fetchedAt: now.toISOString() };
  const inserted = await db.execute({ sql: "insert into documents (kind, id, payload) values (?, ?, ?) on conflict(kind, id) do nothing", args: [KIND, item.id, JSON.stringify(fresh)] });
  if (inserted.rowsAffected === 1) return 1;
  const row = await db.execute({ sql: "select payload from documents where kind = ? and id = ?", args: [KIND, item.id] });
  const current = row.rows[0] ? (JSON.parse(String(row.rows[0].payload)) as SummaryRecord) : null;
  if (!current || current.summary) return null;
  const age = now.getTime() - new Date(current.fetchedAt).getTime();
  const due = current.status === "pending" ? age > STALE_PENDING_MS : age > RETRY_AFTER_MS;
  if (!due || current.attempts >= MAX_ATTEMPTS) return null;
  const next: SummaryRecord = { ...current, status: "pending", attempts: current.attempts + 1, fetchedAt: now.toISOString() };
  const updated = await db.execute({
    sql: "update documents set payload = ? where kind = ? and id = ? and json_extract(payload, '$.fetchedAt') = ?",
    args: [JSON.stringify(next), KIND, item.id, current.fetchedAt],
  });
  return updated.rowsAffected === 1 ? next.attempts : null;
}

async function save(item: SummaryCandidate, attempts: number, result: SummaryResult): Promise<void> {
  const record: SummaryRecord = { url: item.url, headline: item.headline, status: "done", attempts, fetchedAt: new Date().toISOString(), ...result };
  await database().execute({ sql: "update documents set payload = ? where kind = ? and id = ?", args: [JSON.stringify(record), KIND, item.id] });
}

/**
 * Fetches summaries for up to `budget` stories that need one, a few at a time, stopping at the deadline.
 * Never throws; a failed article is recorded and retried later (at most three times).
 */
export async function ensureSummaries(
  items: SummaryCandidate[],
  options: { budget?: number; concurrency?: number; deadlineMs?: number } = {},
): Promise<{ checked: number; fetched: number; found: number }> {
  const { budget = 8, concurrency = 3, deadlineMs = 15_000 } = options;
  const deadline = Date.now() + deadlineMs;
  const seen = new Set<string>();
  const queue = items.filter((item) => needsSummary(item) && !seen.has(item.id) && seen.add(item.id));
  const cached = await readSummaries(queue.map((item) => item.id));
  const todo = queue.filter((item) => !cached[item.id]).slice(0, budget * 2);
  let fetched = 0;
  let found = 0;
  const worker = async () => {
    while (todo.length && fetched < budget && Date.now() < deadline - 2000) {
      const item = todo.shift()!;
      try {
        const attempts = await claim(item, new Date());
        if (attempts === null) continue;
        fetched++;
        const result = await findSummary({ url: item.url, headline: stripSourceSuffix(item.headline, item.source) }, fetch, Math.max(3000, deadline - Date.now() - 1000));
        await save(item, attempts, result);
        if (result.summary) found++;
      } catch (error) {
        console.error("summary fetch failed", item.id, (error as Error).message);
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return { checked: queue.length, fetched, found };
}

/**
 * Cron step: summaries for today's general headlines first, then news on the companies people hold or watch.
 * Bounded by a budget and a deadline so the tick stays inside its time limit.
 */
export async function runSummaryTick(options: { budget?: number; deadlineMs?: number } = {}): Promise<{ checked: number; fetched: number; found: number }> {
  const { getCompanyNews, getGeneralNews, finnhubEnabled } = await import("../finnhub/client");
  const { relevantGeneralNews } = await import("../finnhub/map");
  const { COMPANIES } = await import("../catalog");
  if (!finnhubEnabled()) return { checked: 0, fetched: 0, found: 0 };
  const general = await getGeneralNews();
  const items: SummaryCandidate[] = relevantGeneralNews(general.value ?? [], COMPANIES).map((item) => ({ ...item }));
  const tickers = await all<{ ticker: string; n: number }>(
    "select ticker, count(*) as n from (select ticker from positions union all select ticker from watchlist) group by ticker order by n desc limit 6",
  ).catch(() => []);
  for (const { ticker } of tickers) {
    const news = await getCompanyNews(ticker);
    items.push(...(news.value ?? []).map((item) => ({ ...item })));
  }
  return ensureSummaries(items, { budget: options.budget ?? 10, concurrency: 4, deadlineMs: options.deadlineMs ?? 15_000 });
}
