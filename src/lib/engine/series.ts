import { addDays, localDateKey, usEquitySession, zonedParts, zonedTimeToUtc } from "./time";

/** A price bar from a real provider. `t` is the exchange-local "YYYY-MM-DD" or "YYYY-MM-DD HH:MM:SS". */
export type Bar = { t: string; open: number; high: number; low: number; close: number; volume: number };

export type Range = "1D" | "1W" | "1M" | "6M" | "1Y";
export const RANGES: readonly Range[] = ["1D", "1W", "1M", "6M", "1Y"];
export const DEFAULT_RANGE: Range = "6M";

/** The three provider requests that serve all five ranges (one daily request covers 1M, 6M and 1Y). */
export type SeriesKind = "d5" | "w30" | "daily";

export const SERIES: Record<SeriesKind, { interval: string; outputsize: number }> = {
  d5: { interval: "5min", outputsize: 100 },
  w30: { interval: "30min", outputsize: 70 },
  daily: { interval: "1day", outputsize: 260 },
};

export function parseRange(value: string | undefined | null): Range {
  const upper = (value ?? "").toUpperCase();
  return (RANGES as readonly string[]).includes(upper) ? (upper as Range) : DEFAULT_RANGE;
}

export function seriesFor(range: Range): SeriesKind {
  if (range === "1D") return "d5";
  if (range === "1W") return "w30";
  return "daily";
}

export const RANGE_LABEL: Record<Range, string> = {
  "1D": "today's session",
  "1W": "the past week",
  "1M": "the past month",
  "6M": "the past six months",
  "1Y": "the past year",
};

export function validSymbol(value: string): boolean {
  return /^[A-Z][A-Z0-9.\-]{0,9}$/.test(value);
}

export type ParsedSeries = { ok: true; bars: Bar[] } | { ok: false; code: number | null; message: string };

/** Twelve Data time_series JSON (newest first, numbers as strings) -> ascending bars. Bad rows are dropped. */
export function parseTimeSeries(json: unknown): ParsedSeries {
  if (!json || typeof json !== "object") return { ok: false, code: null, message: "empty response" };
  const body = json as { status?: unknown; code?: unknown; message?: unknown; values?: unknown };
  if (body.status === "error" || typeof body.code === "number") {
    return { ok: false, code: typeof body.code === "number" ? body.code : null, message: typeof body.message === "string" ? body.message.slice(0, 160) : "error" };
  }
  if (!Array.isArray(body.values)) return { ok: false, code: null, message: "no values" };
  const bars: Bar[] = [];
  for (const row of body.values as Record<string, unknown>[]) {
    const bar = {
      t: typeof row.datetime === "string" ? row.datetime : "",
      open: Number(row.open),
      high: Number(row.high),
      low: Number(row.low),
      close: Number(row.close),
      volume: Number(row.volume ?? 0),
    };
    if (!bar.t || ![bar.open, bar.high, bar.low, bar.close].every((value) => Number.isFinite(value) && value > 0)) continue;
    if (!Number.isFinite(bar.volume)) bar.volume = 0;
    bars.push(bar);
  }
  bars.sort((a, b) => a.t.localeCompare(b.t));
  if (!bars.length) return { ok: false, code: null, message: "no usable bars" };
  return { ok: true, bars };
}

const DAY = (bar: Bar) => bar.t.slice(0, 10);

/** The bars to draw for a range, cut from the series that serves it. */
export function sliceForRange(range: Range, bars: Bar[]): Bar[] {
  if (!bars.length) return [];
  if (range === "1D") {
    const last = DAY(bars[bars.length - 1]);
    return bars.filter((bar) => DAY(bar) === last);
  }
  if (range === "1W") {
    const days = [...new Set(bars.map(DAY))].slice(-5);
    return bars.filter((bar) => days.includes(DAY(bar)));
  }
  const count = range === "1M" ? 22 : range === "6M" ? 126 : 252;
  return bars.slice(-count);
}

export function rangeChange(bars: Bar[]): { pct: number; from: number; to: number } | null {
  if (bars.length < 2) return null;
  const from = bars[0].open > 0 && bars[0].t.length > 10 ? bars[0].open : bars[0].close;
  const to = bars[bars.length - 1].close;
  return { pct: to / from - 1, from, to };
}

/** The most recent 4:05pm New York weekday at or before `now` (a few minutes after the close). */
export function lastCloseAt(now: Date): Date {
  let key = localDateKey(zonedParts(now, "America/New_York"));
  for (let i = 0; i < 10; i++) {
    const [year, month, day] = key.split("-").map(Number);
    const parts = zonedParts(zonedTimeToUtc({ year, month, day, hour: 12 }, "America/New_York"), "America/New_York");
    if (parts.weekday !== 0 && parts.weekday !== 6) {
      const close = zonedTimeToUtc({ year, month, day, hour: 16, minute: 5 }, "America/New_York");
      if (close.getTime() <= now.getTime()) return close;
    }
    key = addDays(key, -1);
  }
  return new Date(now.getTime() - 86400000);
}

const MIN = 60_000;
/** How long each stored series counts as fresh, by what the market is doing. */
export const FRESH = { d5Open: 3 * MIN, w30Open: 15 * MIN, dailyOpen: 3 * 60 * MIN } as const;

/**
 * Daily bars: after a close they stay fresh until the next close (so about one request per symbol per trading day).
 * Intraday series: a few minutes while the market is open; once the close is in them they stay fresh until the next one.
 */
export function isFresh(kind: SeriesKind, fetchedAtMs: number, nowMs: number): boolean {
  const now = new Date(nowMs);
  const age = nowMs - fetchedAtMs;
  if (age < 0) return true;
  const sinceClose = fetchedAtMs >= lastCloseAt(now).getTime();
  const open = usEquitySession(now) === "open";
  if (open) {
    const ttl = kind === "d5" ? FRESH.d5Open : kind === "w30" ? FRESH.w30Open : FRESH.dailyOpen;
    return age < ttl;
  }
  return sinceClose;
}

// ---------------------------------------------------------------------------------------------------------------
// Request budget: a pure state machine, so the limits are testable. The caller stores the state (compare-and-swap).

export const LIMITS = {
  /** The Basic plan allows 8 credits a minute and 800 a day; stay under both with a little headroom. */
  perMinute: 7,
  perDay: 780,
} as const;

export type Budget = {
  minute: number; // floor(epoch ms / 60000)
  minuteUsed: number;
  day: string; // UTC YYYY-MM-DD (the provider's daily counter resets at 00:00 UTC)
  dayUsed: number;
  blockedUntil: number; // epoch ms
  failures: number;
};

export function emptyBudget(now: number): Budget {
  return { minute: Math.floor(now / MIN), minuteUsed: 0, day: new Date(now).toISOString().slice(0, 10), dayUsed: 0, blockedUntil: 0, failures: 0 };
}

export type Reservation = { ok: true; state: Budget } | { ok: false; reason: "backoff" | "minute" | "day"; retryAt: number };

export function reserve(state: Budget | null, now: number, credits = 1, limits: { perMinute: number; perDay: number } = LIMITS): Reservation {
  const next: Budget = { ...(state ?? emptyBudget(now)) };
  const minute = Math.floor(now / MIN);
  const day = new Date(now).toISOString().slice(0, 10);
  if (next.minute !== minute) {
    next.minute = minute;
    next.minuteUsed = 0;
  }
  if (next.day !== day) {
    next.day = day;
    next.dayUsed = 0;
  }
  if (next.blockedUntil > now) return { ok: false, reason: "backoff", retryAt: next.blockedUntil };
  if (next.dayUsed + credits > limits.perDay) return { ok: false, reason: "day", retryAt: Date.parse(`${day}T00:00:00Z`) + 86400000 };
  if (next.minuteUsed + credits > limits.perMinute) return { ok: false, reason: "minute", retryAt: (minute + 1) * MIN };
  next.minuteUsed += credits;
  next.dayUsed += credits;
  return { ok: true, state: next };
}

/** After a provider "too many requests" error: wait a minute, doubling per repeat, capped at 15 minutes. A daily-limit error waits for 00:00 UTC. */
export function afterRateLimit(state: Budget, now: number, message: string): Budget {
  const failures = state.failures + 1;
  const daily = /day|daily/i.test(message);
  const until = daily
    ? Date.parse(`${new Date(now).toISOString().slice(0, 10)}T00:00:00Z`) + 86400000
    : now + Math.min(15 * MIN, 65_000 * 2 ** (failures - 1));
  return { ...state, failures, blockedUntil: until, ...(daily ? { dayUsed: LIMITS.perDay } : {}) };
}

export function afterSuccess(state: Budget): Budget {
  return state.failures ? { ...state, failures: 0 } : state;
}
