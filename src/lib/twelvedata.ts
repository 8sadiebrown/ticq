import "server-only";

import { database, get, run } from "./db";
import { afterRateLimit, afterSuccess, LIMITS, parseTimeSeries, reserve, SERIES, seriesFor, sliceForRange, isFresh, validSymbol, type Bar, type Budget, type Range, type Reservation, type SeriesKind } from "./engine/series";

/**
 * Price history from Twelve Data (free Basic plan: 8 credits a minute, 800 a day, 1 credit per symbol per request).
 * Series are stored in the database, so a page view costs a request only when the stored copy is out of date,
 * and every request first passes the shared budget below. The API key is only ever sent in a header.
 */
const KIND = "tdbars";
const BUDGET_KEY = "td_budget";
const BASE = "https://api.twelvedata.com";

export function chartsEnabled(): boolean {
  return Boolean(process.env.TWELVEDATA_API_KEY);
}

type Stored = { status: "ok"; fetchedAt: string; bars: Bar[] } | { status: "none"; fetchedAt: string; reason: string };

export type SeriesResult =
  | { state: "ok" | "stale"; bars: Bar[]; fetchedAt: string }
  | { state: "unavailable"; bars: []; fetchedAt: null; reason: string };

const normalize = (ticker: string) => ticker.trim().toUpperCase().replace(/-/g, ".");

async function readStored(ticker: string, kind: SeriesKind): Promise<Stored | null> {
  const row = await get<{ payload: string }>("select payload from documents where kind = ? and id = ?", [KIND, `${ticker}:${kind}`]).catch(() => undefined);
  if (!row) return null;
  try {
    return JSON.parse(row.payload) as Stored;
  } catch {
    return null;
  }
}

async function writeStored(ticker: string, kind: SeriesKind, value: Stored): Promise<void> {
  await run("insert into documents (kind, id, payload) values (?, ?, ?) on conflict(kind, id) do update set payload = excluded.payload", [KIND, `${ticker}:${kind}`, JSON.stringify(value)]);
}

async function readBudget(): Promise<{ raw: string | null; state: Budget | null }> {
  const row = await get<{ value: string }>("select value from meta where key = ?", [BUDGET_KEY]).catch(() => undefined);
  if (!row) return { raw: null, state: null };
  try {
    return { raw: row.value, state: JSON.parse(row.value) as Budget };
  } catch {
    return { raw: row.value, state: null };
  }
}

/** Reserve one credit against the shared per-minute and per-day budget (compare-and-swap, safe across serverless instances). */
async function reserveCredit(now: number): Promise<Reservation> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { raw, state } = await readBudget();
    const result = reserve(state, now);
    if (!result.ok) return result;
    const json = JSON.stringify(result.state);
    if (raw === null) {
      try {
        await run("insert into meta (key, value) values (?, ?)", [BUDGET_KEY, json]);
        return result;
      } catch {
        continue;
      }
    }
    const done = await database().execute({ sql: "update meta set value = ? where key = ? and value = ?", args: [json, BUDGET_KEY, raw] });
    if (done.rowsAffected === 1) return result;
  }
  return { ok: false, reason: "minute", retryAt: now + 5_000 };
}

async function patchBudget(change: (state: Budget) => Budget): Promise<void> {
  const { state } = await readBudget();
  if (!state) return;
  await run("update meta set value = ? where key = ?", [JSON.stringify(change(state)), BUDGET_KEY]).catch(() => undefined);
}

const inflight = new Map<string, Promise<SeriesResult>>();

function fallback(stored: Stored | null, reason: string): SeriesResult {
  if (stored?.status === "ok") return { state: "stale", bars: stored.bars, fetchedAt: stored.fetchedAt };
  return { state: "unavailable", bars: [], fetchedAt: null, reason };
}

/** Stored series for a ticker; refreshes from Twelve Data when out of date, the budget allows, and `fetch` is true. */
export async function getSeries(input: string, kind: SeriesKind, options: { fetch?: boolean; timeoutMs?: number } = {}): Promise<SeriesResult> {
  const ticker = normalize(input);
  if (!validSymbol(ticker)) return { state: "unavailable", bars: [], fetchedAt: null, reason: "That doesn't look like a ticker." };
  const stored = await readStored(ticker, kind);
  const now = Date.now();
  if (stored?.status === "ok" && isFresh(kind, Date.parse(stored.fetchedAt), now)) return { state: "ok", bars: stored.bars, fetchedAt: stored.fetchedAt };
  // A symbol the provider does not know is remembered for six hours so it cannot burn credits.
  if (stored?.status === "none" && now - Date.parse(stored.fetchedAt) < 6 * 3_600_000) return { state: "unavailable", bars: [], fetchedAt: null, reason: stored.reason };
  if (options.fetch === false || !chartsEnabled()) return fallback(stored, chartsEnabled() ? "Not loaded yet." : "Price history isn't connected.");
  const key = `${ticker}:${kind}`;
  const pending = inflight.get(key);
  if (pending) return pending;
  const task = refresh(ticker, kind, stored, options.timeoutMs ?? 7_000).finally(() => inflight.delete(key));
  inflight.set(key, task);
  return task;
}

async function refresh(ticker: string, kind: SeriesKind, stored: Stored | null, timeoutMs: number): Promise<SeriesResult> {
  const reservation = await reserveCredit(Date.now());
  if (!reservation.ok) return fallback(stored, "Price history is catching up. Try again in a minute.");
  const spec = SERIES[kind];
  const params = new URLSearchParams({ symbol: ticker, interval: spec.interval, outputsize: String(spec.outputsize), order: "DESC", timezone: "Exchange" });
  let response: Response;
  try {
    response = await fetch(`${BASE}/time_series?${params}`, {
      headers: { Authorization: `apikey ${process.env.TWELVEDATA_API_KEY}` },
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch {
    return fallback(stored, "Price history didn't load. Try again shortly.");
  }
  let json: unknown = null;
  try {
    json = await response.json();
  } catch {
    json = null;
  }
  const left = Number(response.headers.get("api-credits-left"));
  if (Number.isFinite(left) && response.headers.get("api-credits-left") !== null && left <= 0) {
    await patchBudget((state) => ({ ...state, minuteUsed: LIMITS.perMinute }));
  }
  const parsed = parseTimeSeries(json);
  if (parsed.ok) {
    const value: Stored = { status: "ok", fetchedAt: new Date().toISOString(), bars: parsed.bars };
    await writeStored(ticker, kind, value).catch(() => undefined);
    await patchBudget(afterSuccess);
    return { state: "ok", bars: value.bars, fetchedAt: value.fetchedAt };
  }
  if (response.status === 429 || parsed.code === 429) {
    await patchBudget((state) => afterRateLimit(state, Date.now(), parsed.message));
    return fallback(stored, "Price history is catching up. Try again in a minute.");
  }
  if (parsed.code === 400 || parsed.code === 404) {
    // Unknown symbol or one the plan does not cover: remember that instead of asking again.
    if (stored?.status !== "ok") await writeStored(ticker, kind, { status: "none", fetchedAt: new Date().toISOString(), reason: "Price history isn't available for this ticker." }).catch(() => undefined);
    return fallback(stored, "Price history isn't available for this ticker.");
  }
  if (parsed.code === 401 || parsed.code === 403) return fallback(stored, "Price history isn't connected.");
  return fallback(stored, "Price history didn't load. Try again shortly.");
}

export type ChartData = { range: Range; state: "ok" | "stale" | "unavailable"; bars: Bar[]; fetchedAt: string | null; reason?: string };

/** The bars for one range of one ticker, from real data only. */
export async function getChart(ticker: string, range: Range, options: { fetch?: boolean } = {}): Promise<ChartData> {
  const result = await getSeries(ticker, seriesFor(range), options);
  if (result.state === "unavailable") return { range, state: "unavailable", bars: [], fetchedAt: null, reason: result.reason };
  const bars = sliceForRange(range, result.bars);
  if (bars.length < 2) return { range, state: "unavailable", bars: [], fetchedAt: null, reason: "There isn't enough price history for this range yet." };
  return { range, state: result.state, bars, fetchedAt: result.fetchedAt };
}

/** Stored daily closes only (never a request); used for sparklines and indicators. */
export async function cachedCloses(tickers: string[]): Promise<Record<string, number[]>> {
  const out: Record<string, number[]> = {};
  for (const ticker of tickers) {
    const stored = await readStored(normalize(ticker), "daily");
    if (stored?.status === "ok") out[ticker] = stored.bars.map((bar) => bar.close);
  }
  return out;
}

/** Stored daily bars only (never a request), with their dates; used for portfolio risk. */
export async function cachedBars(tickers: string[]): Promise<Record<string, Bar[]>> {
  const out: Record<string, Bar[]> = {};
  for (const ticker of tickers) {
    const stored = await readStored(normalize(ticker), "daily");
    if (stored?.status === "ok") out[ticker] = stored.bars;
  }
  return out;
}

/** Fill in daily bars for tickers whose stored copy is out of date, at most `max` requests (the cron and `after()` use this). */
export async function warmDaily(tickers: string[], max: number): Promise<{ requested: number; ok: number }> {
  let requested = 0;
  let ok = 0;
  for (const ticker of [...new Set(tickers.map(normalize))]) {
    if (requested >= max) break;
    const stored = await readStored(ticker, "daily");
    if (stored?.status === "ok" && isFresh("daily", Date.parse(stored.fetchedAt), Date.now())) continue;
    if (stored?.status === "none" && Date.now() - Date.parse(stored.fetchedAt) < 6 * 3_600_000) continue;
    requested++;
    const result = await getSeries(ticker, "daily", { timeoutMs: 8_000 });
    if (result.state === "ok") ok++;
    else if (result.state === "unavailable") break;
  }
  return { requested, ok };
}
