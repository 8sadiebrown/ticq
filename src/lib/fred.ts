import "server-only";

import { get, run } from "./db";
import { buildMacro, macroIsStale, MACRO_SERIES, parseObservations, type MacroSnapshot, type Observation } from "./engine/macro";

/**
 * Economy readings from FRED (St. Louis Fed). One stored snapshot, refreshed by the cron about every six hours
 * (the underlying series update at most daily), so FRED's 120 requests a minute limit is nowhere near.
 * The API key travels in the query string FRED requires, so URLs are never logged.
 */
const KIND = "macro";
const ID = "snapshot";
const BACKOFF = "fred_backoff";
export const MACRO_MAX_AGE_MS = 6 * 3_600_000;

export function macroEnabled(): boolean {
  return Boolean(process.env.FRED_API_KEY);
}

export async function readMacro(): Promise<MacroSnapshot | null> {
  const row = await get<{ payload: string }>("select payload from documents where kind = ? and id = ?", [KIND, ID]).catch(() => undefined);
  if (!row) return null;
  try {
    return JSON.parse(row.payload) as MacroSnapshot;
  } catch {
    return null;
  }
}

export async function fetchSeries(series: string, limit: number): Promise<{ ok: true; observations: Observation[] } | { ok: false; status: number }> {
  const params = new URLSearchParams({ series_id: series, api_key: process.env.FRED_API_KEY ?? "", file_type: "json", sort_order: "desc", limit: String(limit) });
  try {
    const response = await fetch(`https://api.stlouisfed.org/fred/series/observations?${params}`, { signal: AbortSignal.timeout(8_000), cache: "no-store" });
    if (!response.ok) return { ok: false, status: response.status };
    return { ok: true, observations: parseObservations(await response.json()) };
  } catch {
    return { ok: false, status: 0 };
  }
}

export type MacroRefresh = { skipped?: string; fetched: number; failed: number };

/** Refresh the stored snapshot. A series that fails keeps its previous reading; nothing is invented. */
export async function refreshMacro(options: { force?: boolean } = {}): Promise<MacroRefresh> {
  if (!macroEnabled()) return { skipped: "no key", fetched: 0, failed: 0 };
  const previous = await readMacro();
  if (!options.force && !macroIsStale(previous, Date.now(), MACRO_MAX_AGE_MS)) return { skipped: "fresh", fetched: 0, failed: 0 };
  const backoff = await get<{ value: string }>("select value from meta where key = ?", [BACKOFF]).catch(() => undefined);
  if (backoff && Number(backoff.value) > Date.now()) return { skipped: "backoff", fetched: 0, failed: 0 };
  const results = await Promise.all(MACRO_SERIES.map((spec) => fetchSeries(spec.series, spec.limit)));
  const raw: Record<string, Observation[]> = {};
  let failed = 0;
  let throttled = false;
  results.forEach((result, index) => {
    if (result.ok) raw[MACRO_SERIES[index].series] = result.observations;
    else {
      failed++;
      if (result.status === 429 || result.status >= 500) throttled = true;
    }
  });
  if (throttled) await run("insert into meta (key, value) values (?, ?) on conflict(key) do update set value = excluded.value", [BACKOFF, String(Date.now() + 15 * 60_000)]).catch(() => undefined);
  const fresh = buildMacro(raw, new Date().toISOString());
  const kept = (previous?.items ?? []).filter((item) => !fresh.items.some((next) => next.id === item.id));
  const items = MACRO_SERIES.map((spec) => fresh.items.find((item) => item.id === spec.id) ?? kept.find((item) => item.id === spec.id)).filter((item) => item !== undefined);
  if (!fresh.items.length) return { fetched: 0, failed };
  const snapshot: MacroSnapshot = { fetchedAt: failed ? previous?.fetchedAt ?? fresh.fetchedAt : fresh.fetchedAt, items };
  await run("insert into documents (kind, id, payload) values (?, ?, ?) on conflict(kind, id) do update set payload = excluded.payload", [KIND, ID, JSON.stringify(snapshot)]);
  return { fetched: fresh.items.length, failed };
}

/** The stored snapshot; fetches once, inline, only when nothing has ever been stored. */
export async function getMacro(): Promise<MacroSnapshot | null> {
  const stored = await readMacro();
  if (stored || !macroEnabled()) return stored;
  await refreshMacro().catch(() => undefined);
  return readMacro();
}
