import "server-only";

import { all, database, get, run } from "../db";
import { realUrl, stripSourceSuffix } from "../copy";
import { weakSummary } from "./extract";
import { findSummary, type SummaryResult } from "./fetcher";
import { directLink, needsResolve, resolveArticleUrl } from "./links";
import { callGemini, FALLBACK_GEMINI_MODEL, geminiEnabled, geminiModel, groundedRewrite, MIN_INPUT_WORDS, type RewriteInput } from "./gemini";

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
  /** Gemini rewrite of `summary`, when one passed the grounding checks. */
  ai?: string;
  aiModel?: string;
  /** "done": rewrite used; "kept": input too thin, extracted text kept; "rejected": rewrite failed a check. */
  aiStatus?: "done" | "kept" | "rejected";
  aiAttempts?: number;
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
      const best = record.ai || record.summary;
      if (best) out[row.id] = best;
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
        // A summary read from the article itself also tells us the real article URL.
        if (result.via === "page" && result.sourceUrl && needsResolve(item.url) && directLink(result.sourceUrl)) {
          await saveFoundLink(item, result.sourceUrl, "redirect").catch(() => undefined);
        }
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
export async function runSummaryTick(
  options: { budget?: number; deadlineMs?: number; linkBudget?: number; linkDeadlineMs?: number } = {},
): Promise<{ checked: number; fetched: number; found: number; links?: { checked: number; resolved: number; found: number } }> {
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
  const summaries = await ensureSummaries(items, { budget: options.budget ?? 10, concurrency: 4, deadlineMs: options.deadlineMs ?? 15_000 });
  const links = await ensureLinks(items, { budget: options.linkBudget ?? 12, concurrency: 4, deadlineMs: options.linkDeadlineMs ?? 10_000 });
  return { ...summaries, links };
}

// ---------------------------------------------------------------------------------------------------------------
// Real article links (documents kind "link", id = story id). Resolved once per story, retried a few times.

const LINK = "link";

type LinkRecord = { url: string; articleUrl: string | null; via: string; status: string; attempts: number; at: string };

export type LinkCandidate = { id: string; url: string; headline: string; source?: string };

/** Resolved article URLs by story id (only the ones that found one). One query. */
export async function readLinks(ids: string[]): Promise<Record<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))].slice(0, 200);
  if (!unique.length) return {};
  try {
    const rows = await all<{ id: string; payload: string }>(
      `select id, payload from documents where kind = ? and id in (${unique.map(() => "?").join(",")})`,
      [LINK, ...unique],
    );
    const out: Record<string, string> = {};
    for (const row of rows) {
      const record = JSON.parse(row.payload) as LinkRecord;
      if (record.articleUrl) out[row.id] = record.articleUrl;
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * The link "Read full article" opens: the resolved publisher URL, else the feed link when it already is the
 * article, else null (the button is hidden rather than pointing at a redirect page).
 */
export function articleLink(story: { id: string; url?: string | null; articleUrl?: string | null }, resolved: Record<string, string>): string | null {
  return resolved[story.id] ?? directLink(story.articleUrl) ?? directLink(story.url);
}

async function claimLink(item: LinkCandidate, now: Date): Promise<number | null> {
  const db = database();
  const fresh: LinkRecord = { url: item.url, articleUrl: null, via: "pending", status: "pending", attempts: 1, at: now.toISOString() };
  const inserted = await db.execute({ sql: "insert into documents (kind, id, payload) values (?, ?, ?) on conflict(kind, id) do nothing", args: [LINK, item.id, JSON.stringify(fresh)] });
  if (inserted.rowsAffected === 1) return 1;
  const row = await db.execute({ sql: "select payload from documents where kind = ? and id = ?", args: [LINK, item.id] });
  const current = row.rows[0] ? (JSON.parse(String(row.rows[0].payload)) as LinkRecord) : null;
  if (!current || current.articleUrl) return null;
  const age = now.getTime() - new Date(current.at).getTime();
  const due = current.via === "pending" ? age > STALE_PENDING_MS : age > RETRY_AFTER_MS;
  if (!due || current.attempts >= MAX_ATTEMPTS) return null;
  const next: LinkRecord = { ...current, via: "pending", attempts: current.attempts + 1, at: now.toISOString() };
  const updated = await db.execute({
    sql: "update documents set payload = ? where kind = ? and id = ? and json_extract(payload, '$.at') = ?",
    args: [JSON.stringify(next), LINK, item.id, current.at],
  });
  return updated.rowsAffected === 1 ? next.attempts : null;
}

/** Records a link found by the summary step, so the link step does not search again. */
async function saveFoundLink(item: LinkCandidate, articleUrl: string, via: string): Promise<void> {
  const record: LinkRecord = { url: item.url, articleUrl, via, status: "summary", attempts: 1, at: new Date().toISOString() };
  await database().execute({
    sql: "insert into documents (kind, id, payload) values (?, ?, ?) on conflict(kind, id) do update set payload = excluded.payload where json_extract(documents.payload, '$.articleUrl') is null",
    args: [LINK, item.id, JSON.stringify(record)],
  });
}

/** Resolves article links for up to `budget` stories whose feed link is a redirect wrapper. Never throws. */
export async function ensureLinks(
  items: LinkCandidate[],
  options: { budget?: number; concurrency?: number; deadlineMs?: number } = {},
): Promise<{ checked: number; resolved: number; found: number }> {
  const { budget = 10, concurrency = 4, deadlineMs = 12_000 } = options;
  const deadline = Date.now() + deadlineMs;
  const seen = new Set<string>();
  const queue = items.filter((item) => needsResolve(item.url) && !seen.has(item.id) && seen.add(item.id));
  const cached = await readLinks(queue.map((item) => item.id));
  const todo = queue.filter((item) => !cached[item.id]).slice(0, budget * 2);
  const copies = await readSummaryCopies(todo.map((item) => item.id));
  let resolved = 0;
  let found = 0;
  const worker = async () => {
    while (todo.length && resolved < budget && Date.now() < deadline - 1500) {
      const item = todo.shift()!;
      try {
        const attempts = await claimLink(item, new Date());
        if (attempts === null) continue;
        resolved++;
        const result = await resolveArticleUrl({ url: item.url, headline: stripSourceSuffix(item.headline, item.source), source: item.source, copyUrl: copies[item.id] });
        const record: LinkRecord = { url: item.url, articleUrl: result.articleUrl, via: result.via, status: result.status, attempts, at: new Date().toISOString() };
        await database().execute({ sql: "update documents set payload = ? where kind = ? and id = ?", args: [JSON.stringify(record), LINK, item.id] });
        if (result.articleUrl) found++;
      } catch (error) {
        console.error("link resolve failed", item.id, (error as Error).message);
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return { checked: queue.length, resolved, found };
}

/** The free copy each summary was read from, by story id. */
async function readSummaryCopies(ids: string[]): Promise<Record<string, string>> {
  if (!ids.length) return {};
  try {
    const rows = await all<{ id: string; payload: string }>(
      `select id, payload from documents where kind = ? and id in (${ids.map(() => "?").join(",")})`,
      [KIND, ...ids],
    );
    const out: Record<string, string> = {};
    for (const row of rows) {
      const record = JSON.parse(row.payload) as SummaryRecord;
      if (record.sourceUrl && directLink(record.sourceUrl)) out[row.id] = record.sourceUrl;
    }
    return out;
  } catch {
    return {};
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Gemini rewrite pass (only with GEMINI_API_KEY). Batched, budgeted per tick, with backoff on rate limits.

const BACKOFF_KEY = "gemini_backoff";
const BATCH = 8;

type Backoff = { until: string; failures: number; last?: string };

async function readBackoff(): Promise<Backoff | null> {
  const row = await get<{ value: string }>("select value from meta where key = ?", [BACKOFF_KEY]).catch(() => undefined);
  return row ? (JSON.parse(row.value) as Backoff) : null;
}

async function writeBackoff(value: Backoff | null): Promise<void> {
  if (!value) {
    await run("delete from meta where key = ?", [BACKOFF_KEY]);
    return;
  }
  await run("insert into meta (key, value) values (?, ?) on conflict(key) do update set value = excluded.value", [BACKOFF_KEY, JSON.stringify(value)]);
}

async function updateRecord(id: string, patch: Partial<SummaryRecord>, remove: (keyof SummaryRecord)[] = []): Promise<void> {
  const row = await get<{ payload: string }>("select payload from documents where kind = ? and id = ?", [KIND, id]);
  if (!row) return;
  const record = { ...(JSON.parse(row.payload) as SummaryRecord), ...patch };
  for (const key of remove) delete record[key];
  await run("update documents set payload = ? where kind = ? and id = ?", [JSON.stringify(record), KIND, id]);
}

export type AiTickResult = { enabled: boolean; skipped?: string; calls: number; rewritten: number; kept: number; rejected: number };

/**
 * Rewrites cached extracted summaries that have not been through Gemini yet: at most `calls` requests of up to
 * eight stories each, spaced out, stopping on a rate limit and backing off (Google's retry hint, else doubling
 * from a minute, capped at an hour). A no-op without GEMINI_API_KEY.
 */
export async function runAiSummaryTick(options: { calls?: number; deadlineMs?: number; env?: Record<string, string | undefined> } = {}): Promise<AiTickResult> {
  const env = options.env ?? process.env;
  const result: AiTickResult = { enabled: geminiEnabled(env), calls: 0, rewritten: 0, kept: 0, rejected: 0 };
  if (!result.enabled) return { ...result, skipped: "no key" };
  const backoff = await readBackoff();
  if (backoff && Date.parse(backoff.until) > Date.now()) return { ...result, skipped: "backoff" };
  const deadline = Date.now() + (options.deadlineMs ?? 25_000);
  const maxCalls = options.calls ?? 2;
  let model = geminiModel(env);
  const rows = await all<{ id: string; payload: string }>(
    `select id, payload from documents where kind = ? and json_extract(payload, '$.status') = 'done'
       and coalesce(json_extract(payload, '$.summary'), '') <> '' and json_extract(payload, '$.aiStatus') is null
       and coalesce(json_extract(payload, '$.aiAttempts'), 0) < 3
     order by json_extract(payload, '$.fetchedAt') desc limit ?`,
    [KIND, maxCalls * BATCH * 2],
  ).catch(() => []);
  const ready: RewriteInput[] = [];
  for (const row of rows) {
    const record = JSON.parse(row.payload) as SummaryRecord;
    const text = record.summary ?? "";
    if (text.split(/\s+/).length < MIN_INPUT_WORDS) {
      await updateRecord(row.id, { aiStatus: "kept" });
      result.kept++;
      continue;
    }
    ready.push({ id: row.id, headline: stripSourceSuffix(record.headline, "Reuters"), text });
  }
  while (ready.length && result.calls < maxCalls && Date.now() < deadline - 5000) {
    if (result.calls > 0) await new Promise((resolve) => setTimeout(resolve, 4000));
    const batch = ready.splice(0, BATCH);
    let call = await callGemini(batch, { apiKey: env.GEMINI_API_KEY!.trim(), model, timeoutMs: Math.min(20_000, deadline - Date.now()) });
    result.calls++;
    if (!call.ok && call.status === 404 && model !== FALLBACK_GEMINI_MODEL) {
      model = FALLBACK_GEMINI_MODEL;
      call = await callGemini(batch, { apiKey: env.GEMINI_API_KEY!.trim(), model, timeoutMs: Math.min(20_000, deadline - Date.now()) });
      result.calls++;
    }
    if (!call.ok) {
      if (call.status === 429 || call.status >= 500 || call.status === 0) {
        const failures = (backoff?.failures ?? 0) + 1;
        const wait = Math.min(3_600_000, call.retryAfterMs ?? 60_000 * 2 ** Math.min(failures - 1, 6));
        await writeBackoff({ until: new Date(Date.now() + wait).toISOString(), failures, last: `${call.status} ${call.message}`.slice(0, 160) });
      } else {
        console.error("gemini summaries failed", call.status, call.message);
        await writeBackoff({ until: new Date(Date.now() + 30 * 60_000).toISOString(), failures: (backoff?.failures ?? 0) + 1, last: `${call.status}`.slice(0, 40) });
      }
      for (const item of batch) {
        const row = rows.find((r) => r.id === item.id);
        const attempts = row ? ((JSON.parse(row.payload) as SummaryRecord).aiAttempts ?? 0) + 1 : 1;
        await updateRecord(item.id, { aiAttempts: attempts });
      }
      break;
    }
    if (backoff) await writeBackoff(null);
    for (const item of batch) {
      const output = call.outputs.find((row) => row.id === item.id);
      const grounded = output ? groundedRewrite(item, output.summary) : "";
      if (grounded) {
        await updateRecord(item.id, { ai: grounded, aiModel: call.model, aiStatus: "done" });
        result.rewritten++;
      } else if (output) {
        // Drop any earlier rewrite so the extracted text is what readers see.
        await updateRecord(item.id, { aiStatus: "rejected", aiModel: call.model }, ["ai"]);
        result.rejected++;
      } else {
        const row = rows.find((r) => r.id === item.id);
        await updateRecord(item.id, { aiAttempts: (row ? (JSON.parse(row.payload) as SummaryRecord).aiAttempts ?? 0 : 0) + 1 });
      }
    }
  }
  return result;
}
