import "server-only";

import { secUserAgent } from "./sec-ua";

import { database, get, run } from "./db";
import {
  buildFinancials,
  excerpt,
  extractSections,
  htmlToText,
  padCik,
  parseSubmissions,
  parseTickerMap,
  searchCompanies,
  secTicker,
  type Filing,
  type Financials,
  type SectionId,
  type Submissions,
  type TickerEntry,
} from "./engine/sec";
import { sampleSection, SUMMARY_VERSION } from "./engine/sec-summary";

/**
 * SEC EDGAR access. SEC asks every automated client to identify itself with a User-Agent that has contact
 * details, and to stay at or under 10 requests a second. Every request goes through one limiter (in-process
 * spacing plus a per-second counter in the database shared by all server instances), and results are cached in
 * the database: the ticker map, submissions and company facts for a day, extracted filing sections forever.
 */
const PER_SECOND = 8;
const DAY_MS = 86_400_000;
const RATE_KEY = "sec_rate";
const BLOCK_KEY = "sec_block";

export type SecResult = { ok: true; text: string } | { ok: false; status: number; blocked: boolean };

let chain: Promise<void> = Promise.resolve();
let lastAt = 0;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** In-process spacing: at most one request every 1000 / PER_SECOND ms from this instance. */
function spaced(): Promise<void> {
  const next = chain.then(async () => {
    const wait = lastAt + Math.ceil(1000 / PER_SECOND) - Date.now();
    if (wait > 0) await sleep(wait);
    lastAt = Date.now();
  });
  chain = next.catch(() => undefined);
  return next;
}

/** Shared counter: no more than PER_SECOND requests in any one clock second across instances. */
async function reserveSecond(): Promise<boolean> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const now = Date.now();
    const second = Math.floor(now / 1000);
    const row = await get<{ value: string }>("select value from meta where key = ?", [RATE_KEY]).catch(() => undefined);
    let state = { second, n: 0 };
    if (row) {
      try {
        const parsed = JSON.parse(row.value) as { second: number; n: number };
        if (parsed.second === second) state = parsed;
      } catch {
        // reset below
      }
    }
    if (state.n >= PER_SECOND) {
      await sleep(1000 - (now % 1000) + 5);
      continue;
    }
    const value = JSON.stringify({ second, n: state.n + 1 });
    try {
      if (!row) {
        await run("insert into meta (key, value) values (?, ?)", [RATE_KEY, value]);
        return true;
      }
      const done = await database().execute({ sql: "update meta set value = ? where key = ? and value = ?", args: [value, RATE_KEY, row.value] });
      if (done.rowsAffected === 1) return true;
    } catch {
      // another instance won the race; try again
    }
  }
  return false;
}

export async function secBlocked(): Promise<{ until: number; reason: string } | null> {
  const row = await get<{ value: string }>("select value from meta where key = ?", [BLOCK_KEY]).catch(() => undefined);
  if (!row) return null;
  try {
    const value = JSON.parse(row.value) as { until: number; reason: string };
    return value.until > Date.now() ? value : null;
  } catch {
    return null;
  }
}

async function setBlock(ms: number, reason: string) {
  await run("insert into meta (key, value) values (?, ?) on conflict(key) do update set value = excluded.value", [BLOCK_KEY, JSON.stringify({ until: Date.now() + ms, reason })]).catch(() => undefined);
}

/** One SEC request: identified, limited, and stopped for a while if SEC says it is being refused. */
export async function secFetch(url: string, timeoutMs = 12_000): Promise<SecResult> {
  const userAgent = secUserAgent();
  if (!userAgent) return { ok: false, status: 0, blocked: false };
  if (await secBlocked()) return { ok: false, status: 403, blocked: true };
  await spaced();
  if (!(await reserveSecond())) return { ok: false, status: 0, blocked: false };
  try {
    const response = await fetch(url, { headers: { "User-Agent": userAgent, Accept: "application/json, text/html;q=0.9, */*;q=0.5" }, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
    if (response.status === 403 || response.status === 429) {
      const body = await response.text().catch(() => "");
      const undeclared = /Undeclared Automated Tool/i.test(body);
      const rate = /Rate Threshold/i.test(body) || response.status === 429;
      await setBlock(undeclared ? 30 * 60_000 : rate ? 10 * 60_000 : 5 * 60_000, undeclared ? "undeclared tool" : rate ? "rate threshold" : `status ${response.status}`);
      console.error(`SEC request refused (${response.status}${undeclared ? ", undeclared tool" : rate ? ", rate threshold" : ""})`);
      return { ok: false, status: response.status, blocked: true };
    }
    if (!response.ok) return { ok: false, status: response.status, blocked: false };
    return { ok: true, text: await response.text() };
  } catch {
    return { ok: false, status: 0, blocked: false };
  }
}

async function readDoc<T>(kind: string, id: string): Promise<T | null> {
  const row = await get<{ payload: string }>("select payload from documents where kind = ? and id = ?", [kind, id]).catch(() => undefined);
  if (!row) return null;
  try {
    return JSON.parse(row.payload) as T;
  } catch {
    return null;
  }
}

async function writeDoc(kind: string, id: string, value: unknown) {
  await run("insert into documents (kind, id, payload) values (?, ?, ?) on conflict(kind, id) do update set payload = excluded.payload", [kind, id, JSON.stringify(value)]).catch(() => undefined);
}

type Dated<T> = { fetchedAt: string; value: T };

/** Cached value, refreshed when older than maxAge; a failed refresh keeps the old copy. */
async function cachedJson<T>(kind: string, id: string, maxAgeMs: number, load: () => Promise<T | null>): Promise<{ value: T | null; fetchedAt: string | null; stale: boolean }> {
  const stored = await readDoc<Dated<T>>(kind, id);
  if (stored && Date.now() - Date.parse(stored.fetchedAt) < maxAgeMs) return { value: stored.value, fetchedAt: stored.fetchedAt, stale: false };
  const fresh = await load().catch(() => null);
  if (fresh !== null) {
    const fetchedAt = new Date().toISOString();
    await writeDoc(kind, id, { fetchedAt, value: fresh });
    return { value: fresh, fetchedAt, stale: false };
  }
  return { value: stored?.value ?? null, fetchedAt: stored?.fetchedAt ?? null, stale: Boolean(stored) };
}

// ---------------------------------------------------------------------------------------------------------------
// Ticker map

let memoryMap: { at: number; entries: TickerEntry[] } | null = null;

export async function tickerMap(): Promise<TickerEntry[]> {
  if (memoryMap && Date.now() - memoryMap.at < 6 * 3_600_000) return memoryMap.entries;
  const result = await cachedJson<[number, string, string][]>("sec", "tickers", DAY_MS, async () => {
    const response = await secFetch("https://www.sec.gov/files/company_tickers.json", 15_000);
    if (!response.ok) return null;
    const entries = parseTickerMap(JSON.parse(response.text));
    return entries.length ? entries.map((entry) => [entry.cik, entry.ticker, entry.name]) : null;
  });
  const entries = (result.value ?? []).map(([cik, ticker, name]) => ({ cik, ticker, name }));
  if (entries.length) memoryMap = { at: Date.now(), entries };
  return entries;
}

export async function lookupTicker(ticker: string): Promise<TickerEntry | null> {
  const wanted = secTicker(ticker);
  return (await tickerMap()).find((entry) => entry.ticker === wanted) ?? null;
}

export async function searchSec(query: string, limit = 12): Promise<TickerEntry[]> {
  return searchCompanies(await tickerMap(), query, limit);
}

// ---------------------------------------------------------------------------------------------------------------
// Submissions and company facts

export async function getSubmissions(cik: number) {
  return cachedJson<Submissions>("sec_sub", padCik(cik), DAY_MS, async () => {
    const response = await secFetch(`https://data.sec.gov/submissions/CIK${padCik(cik)}.json`);
    return response.ok ? parseSubmissions(JSON.parse(response.text)) : null;
  });
}

export async function getFinancials(cik: number) {
  return cachedJson<Financials>("sec_fin", padCik(cik), DAY_MS, async () => {
    const response = await secFetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${padCik(cik)}.json`, 20_000);
    return response.ok ? buildFinancials(JSON.parse(response.text)) : null;
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Filing sections (kept forever per accession number)

export type SectionDoc = {
  accession: string;
  form: string;
  filed: string;
  url: string;
  status: "ready" | "none";
  sections: Partial<Record<SectionId, { excerpt: string; chars: number }>>;
  /** Condensed source text, kept only until the plain-English summary is done (or given up on). */
  sources?: Partial<Record<SectionId, string>>;
  ai?: Partial<Record<SectionId, string[]>>;
  /** One educational sentence per section ("what this means for you"). */
  means?: Partial<Record<SectionId, string>>;
  /** Summary pipeline version. Older documents are re-extracted and re-summarized the next time they are viewed. */
  v?: number;
  company?: string;
  /** What the last summary pass kept and rejected, for debugging prompt quality. */
  notes?: Partial<Record<SectionId, { kept: number; rejected: string[] }>>;
  aiStatus?: "done" | "failed" | "pending";
  aiAttempts?: number;
  model?: string;
  at: string;
};

const SECTION_KIND = "sec_sections";

export async function readSections(accession: string): Promise<SectionDoc | null> {
  return readDoc<SectionDoc>(SECTION_KIND, accession);
}

export async function writeSections(doc: SectionDoc): Promise<void> {
  await writeDoc(SECTION_KIND, doc.accession, doc);
}

export function sectionsStale(doc: SectionDoc | null): boolean {
  return Boolean(doc) && doc!.v !== SUMMARY_VERSION;
}

/**
 * Fetches a 10-K or 10-Q primary document once and stores its Business, Risk Factors and MD&A sections.
 * A document from an older pipeline version is re-extracted (one SEC request); the old summary stays on the
 * page until the new one replaces it.
 */
export async function prepareSections(filing: Filing, options: { company?: string } = {}): Promise<SectionDoc | null> {
  const existing = await readSections(filing.accession);
  if (existing && !sectionsStale(existing)) return existing;
  const response = await secFetch(filing.url, 25_000);
  if (!response.ok) return existing;
  const text = htmlToText(response.text);
  const found = extractSections(text, filing.form, 250_000);
  const ids = Object.keys(found) as SectionId[];
  const sources = Object.fromEntries(ids.map((id) => [id, sampleSection(id, found[id]!)]));
  const doc: SectionDoc = {
    accession: filing.accession,
    form: filing.form,
    filed: filing.filed,
    url: filing.url,
    status: ids.length ? "ready" : "none",
    sections: Object.fromEntries(ids.map((id) => [id, { excerpt: excerpt(id === "risks" ? found[id]! : sources[id]!), chars: found[id]!.length }])),
    sources,
    ai: existing?.ai,
    means: existing?.means,
    v: SUMMARY_VERSION,
    company: options.company ?? existing?.company,
    aiStatus: ids.length ? "pending" : undefined,
    aiAttempts: 0,
    at: new Date().toISOString(),
  };
  await writeSections(doc);
  return doc;
}
