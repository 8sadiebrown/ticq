import "server-only";

import { after } from "next/server";

import { all, get, run } from "./db";
import { finnhubEnabled, getQuotes } from "./finnhub/client";
import { fetchSeries, macroEnabled } from "./fred";
import { buildCalendar, COMMODITY_FUNDS, CRYPTO, FRED_BOARD, fredTile, fundTile, INTERNATIONAL_FUNDS, RELEASES, SECTOR_FUNDS, type BoardTile, type CalendarEvent, type FredTile } from "./engine/board";
import type { Observation } from "./engine/macro";
import { UNIVERSE } from "./fundamentals";

/**
 * Real markets boards, cached in the database so every server instance shares one fetch:
 *  - fund and crypto quotes (Finnhub): 3 minutes
 *  - FRED daily series (FX, oil, dollar index): 6 hours (they update once a day)
 *  - FRED release dates for the economic calendar: 6 hours
 * A refresh takes a short lock so parallel page views do not each call the providers.
 */
const QUOTES_TTL = 3 * 60_000;
const FRED_TTL = 6 * 3_600_000;
const LOCK_MS = 45_000;

type QuoteDoc = { fetchedAt: string; quotes: Record<string, { price: number; prevClose: number } | null> };
type FredDoc = { fetchedAt: string; series: Record<string, Observation[]> };
type CalendarDoc = { fetchedAt: string; dates: Record<string, string[]> };

async function readDoc<T>(id: string): Promise<T | null> {
  const row = await get<{ payload: string }>("select payload from documents where kind = 'board' and id = ?", [id]).catch(() => undefined);
  if (!row) return null;
  try {
    return JSON.parse(row.payload) as T;
  } catch {
    return null;
  }
}

async function writeDoc(id: string, doc: unknown): Promise<void> {
  await run("insert into documents (kind, id, payload) values ('board', ?, ?) on conflict(kind, id) do update set payload = excluded.payload", [id, JSON.stringify(doc)]);
}

const isStale = (doc: { fetchedAt: string } | null, ttl: number) => !doc || Date.now() - Date.parse(doc.fetchedAt) > ttl;

async function takeLock(name: string): Promise<boolean> {
  const key = `board_lock_${name}`;
  const row = await get<{ value: string }>("select value from meta where key = ?", [key]).catch(() => undefined);
  if (row && Date.now() - Number(row.value) < LOCK_MS) return false;
  await run("insert into meta (key, value) values (?, ?) on conflict(key) do update set value = excluded.value", [key, String(Date.now())]).catch(() => undefined);
  return true;
}

async function refreshQuotes(): Promise<void> {
  if (!finnhubEnabled() || !(await takeLock("quotes"))) return;
  const symbols = [...SECTOR_FUNDS, ...INTERNATIONAL_FUNDS, ...COMMODITY_FUNDS].map((spec) => spec.symbol).concat(CRYPTO.map((spec) => spec.symbol));
  const quotes = await getQuotes(symbols);
  const previous = await readDoc<QuoteDoc>("quotes");
  // A symbol that failed this time keeps its last real quote; only a fully empty answer is ignored.
  const merged: QuoteDoc["quotes"] = { ...(previous?.quotes ?? {}) };
  let any = false;
  for (const [symbol, quote] of Object.entries(quotes)) {
    if (quote) {
      merged[symbol] = quote;
      any = true;
    }
  }
  if (any) await writeDoc("quotes", { fetchedAt: new Date().toISOString(), quotes: merged } satisfies QuoteDoc);
}

/** Day moves for the screener's companies: one batch of live quotes at most every 10 minutes, shared by all readers. */
const UNIVERSE_TTL = 10 * 60_000;

export async function loadUniverseMoves(): Promise<Record<string, number>> {
  let doc = await readDoc<QuoteDoc>("universe");
  if (!doc && finnhubEnabled()) {
    await refreshUniverse().catch(() => undefined);
    doc = await readDoc<QuoteDoc>("universe");
  } else if (isStale(doc, UNIVERSE_TTL)) {
    after(() => refreshUniverse().catch(() => undefined));
  }
  const out: Record<string, number> = {};
  for (const [symbol, quote] of Object.entries(doc?.quotes ?? {})) if (quote && quote.prevClose > 0) out[symbol] = quote.price / quote.prevClose - 1;
  return out;
}

async function refreshUniverse(): Promise<void> {
  if (!finnhubEnabled() || !(await takeLock("universe"))) return;
  const quotes = await getQuotes(UNIVERSE);
  const previous = await readDoc<QuoteDoc>("universe");
  const merged: QuoteDoc["quotes"] = { ...(previous?.quotes ?? {}) };
  let any = false;
  for (const [symbol, quote] of Object.entries(quotes)) {
    if (quote) {
      merged[symbol] = quote;
      any = true;
    }
  }
  if (any) await writeDoc("universe", { fetchedAt: new Date().toISOString(), quotes: merged } satisfies QuoteDoc);
}

async function refreshFred(): Promise<void> {
  if (!macroEnabled() || !(await takeLock("fred"))) return;
  const previous = await readDoc<FredDoc>("fred");
  const results = await Promise.all(FRED_BOARD.map((spec) => fetchSeries(spec.series, 4)));
  const series: FredDoc["series"] = { ...(previous?.series ?? {}) };
  let any = false;
  results.forEach((result, index) => {
    if (result.ok && result.observations.length) {
      series[FRED_BOARD[index].series] = result.observations;
      any = true;
    }
  });
  if (any) await writeDoc("fred", { fetchedAt: new Date().toISOString(), series } satisfies FredDoc);
}

async function fetchReleaseDates(releaseId: number, today: string): Promise<string[] | null> {
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - 10 * 86400000).toISOString().slice(0, 10);
  const params = new URLSearchParams({ release_id: String(releaseId), api_key: process.env.FRED_API_KEY ?? "", file_type: "json", realtime_start: from, realtime_end: "9999-12-31", include_release_dates_with_no_data: "true", sort_order: "asc", limit: "12" });
  try {
    const response = await fetch(`https://api.stlouisfed.org/fred/release/dates?${params}`, { signal: AbortSignal.timeout(8_000), cache: "no-store" });
    if (!response.ok) return null;
    const json = (await response.json()) as { release_dates?: { date?: string }[] };
    return (json.release_dates ?? []).map((row) => row.date).filter((date): date is string => typeof date === "string");
  } catch {
    return null;
  }
}

async function refreshCalendar(): Promise<void> {
  if (!macroEnabled() || !(await takeLock("calendar"))) return;
  const today = new Date().toISOString().slice(0, 10);
  const previous = await readDoc<CalendarDoc>("calendar");
  const dates: Record<string, string[]> = { ...(previous?.dates ?? {}) };
  let any = false;
  for (const release of RELEASES) {
    const found = await fetchReleaseDates(release.id, today);
    if (found) {
      dates[release.key] = found;
      any = true;
    }
  }
  if (any) await writeDoc("calendar", { fetchedAt: new Date().toISOString(), dates } satisfies CalendarDoc);
}

/** Refresh whatever is out of date. Safe to call after the response is sent. */
export async function refreshBoard(): Promise<void> {
  const [quotes, fred, calendar] = await Promise.all([readDoc<QuoteDoc>("quotes"), readDoc<FredDoc>("fred"), readDoc<CalendarDoc>("calendar")]);
  await Promise.all([
    isStale(quotes, QUOTES_TTL) ? refreshQuotes().catch(() => undefined) : undefined,
    isStale(fred, FRED_TTL) ? refreshFred().catch(() => undefined) : undefined,
    isStale(calendar, FRED_TTL) ? refreshCalendar().catch(() => undefined) : undefined,
  ]);
}

export type Board = {
  sectors: (BoardTile & { sector: string })[];
  international: BoardTile[];
  commodities: BoardTile[];
  crypto: BoardTile[];
  fx: FredTile[];
  commodityDaily: FredTile[];
  dollar: FredTile[];
  quotesAt: string | null;
  fredAt: string | null;
};

/** The stored boards. When nothing has ever been stored the first view fetches inline; after that it only reads. */
export async function loadBoard(): Promise<{ board: Board; stale: boolean }> {
  let [quotes, fred] = await Promise.all([readDoc<QuoteDoc>("quotes"), readDoc<FredDoc>("fred")]);
  if (!quotes || !fred) {
    await refreshBoard();
    [quotes, fred] = await Promise.all([readDoc<QuoteDoc>("quotes"), readDoc<FredDoc>("fred")]);
  }
  const q = quotes?.quotes ?? {};
  const series = fred?.series ?? {};
  const tiles = FRED_BOARD.map((spec) => fredTile(spec, series[spec.series] ?? [])).filter((tile): tile is FredTile => tile !== null);
  return {
    stale: isStale(quotes, QUOTES_TTL) || isStale(fred, FRED_TTL),
    board: {
      sectors: SECTOR_FUNDS.map((spec) => ({ ...fundTile({ ...spec, label: `${spec.label} (via ${spec.symbol})` }, q[spec.symbol], "Tracked by"), sector: spec.sector })),
      international: INTERNATIONAL_FUNDS.map((spec) => fundTile({ ...spec, label: `${spec.label} (via ${spec.symbol})` }, q[spec.symbol], "Tracked by")),
      commodities: COMMODITY_FUNDS.map((spec) => fundTile({ ...spec, label: `${spec.label} (via ${spec.symbol})` }, q[spec.symbol], "Tracked by")),
      crypto: CRYPTO.map((spec) => ({ id: spec.symbol, symbol: spec.symbol, label: `${spec.label} (${spec.ticker})`, note: `Priced in USDT, a token worth about one U.S. dollar. Moves are versus yesterday's close.`, price: q[spec.symbol]?.price ?? null, changePct: q[spec.symbol] ? q[spec.symbol]!.price / q[spec.symbol]!.prevClose - 1 : null })),
      fx: tiles.filter((tile) => tile.group === "fx"),
      commodityDaily: tiles.filter((tile) => tile.group === "commodity"),
      dollar: tiles.filter((tile) => tile.group === "dollar"),
      quotesAt: quotes?.fetchedAt ?? null,
      fredAt: fred?.fetchedAt ?? null,
    },
  };
}

/** Sector moves for "how is this holding's sector doing" lines: sector name to fractional change. */
export async function sectorMoves(): Promise<{ name: string; changePct: number }[]> {
  const quotes = await readDoc<QuoteDoc>("quotes");
  if (!quotes) return [];
  return SECTOR_FUNDS.flatMap((spec) => {
    const quote = quotes.quotes[spec.symbol];
    return quote ? [{ name: spec.sector, changePct: quote.price / quote.prevClose - 1 }] : [];
  });
}

export async function loadCalendar(): Promise<{ events: CalendarEvent[]; asOf: string | null }> {
  let doc = await readDoc<CalendarDoc>("calendar");
  if (!doc) {
    await refreshCalendar().catch(() => undefined);
    doc = await readDoc<CalendarDoc>("calendar");
  }
  const today = new Date().toISOString().slice(0, 10);
  return { events: buildCalendar(doc?.dates ?? {}, today), asOf: doc?.fetchedAt ?? null };
}

export async function calendarStale(): Promise<boolean> {
  return isStale(await readDoc<CalendarDoc>("calendar"), FRED_TTL);
}

export async function boardDocCount(): Promise<number> {
  const rows = await all<{ id: string }>("select id from documents where kind = 'board'").catch(() => []);
  return rows.length;
}
