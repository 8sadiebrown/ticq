import type { Bar } from "./series";
import { dailyReturns, maxDrawdown, olsBeta, totalReturn, volatility } from "./portfolio";

/** Fewer daily returns than this and a volatility or beta figure is mostly noise. */
export const MIN_RETURNS = 30;

export type RiskStats = {
  days: number;
  from: string;
  to: string;
  vol: number;
  maxDrawdown: number;
  /** null when SPY history was not available for the same days. */
  beta: number | null;
  portfolioReturn: number;
  benchmarkReturn: number | null;
};

export type RiskResult = { ok: true; stats: RiskStats; history: number[]; benchmark: number[] } | { ok: false; reason: string };

/**
 * Risk from real daily closes. The history asks "what if today's positions had been held over this window":
 * shares today times each day's close, on the days every holding has a close. Beta is against SPY on the same
 * days. Not enough common history gives a reason, never a made-up number.
 */
export function computeRisk(positions: { ticker: string; shares: number }[], bars: Record<string, Bar[] | undefined>, benchmarkBars: Bar[] | undefined): RiskResult {
  const held = positions.filter((position) => position.shares > 0);
  if (!held.length) return { ok: false, reason: "No holdings in this view yet." };
  const missing = held.filter((position) => !bars[position.ticker]?.length).map((position) => position.ticker);
  if (missing.length) return { ok: false, reason: `Price history is still loading for ${missing.slice(0, 4).join(", ")}${missing.length > 4 ? " and others" : ""}.` };
  const byDate = held.map((position) => new Map(bars[position.ticker]!.map((bar) => [bar.t.slice(0, 10), bar.close])));
  const bench = benchmarkBars ? new Map(benchmarkBars.map((bar) => [bar.t.slice(0, 10), bar.close])) : null;
  const dates = [...byDate[0].keys()].filter((date) => byDate.every((map) => map.has(date))).sort();
  if (dates.length < MIN_RETURNS + 1) return { ok: false, reason: `Not enough price history yet (${Math.max(0, dates.length - 1)} trading days in common; at least ${MIN_RETURNS} needed).` };
  const history = dates.map((date) => held.reduce((sum, position, index) => sum + position.shares * byDate[index].get(date)!, 0));
  const withBench = bench ? dates.filter((date) => bench.has(date)) : [];
  const benchmark = withBench.length === dates.length ? dates.map((date) => bench!.get(date)!) : [];
  const returns = dailyReturns(history);
  return {
    ok: true,
    history,
    benchmark,
    stats: {
      days: returns.length,
      from: dates[0],
      to: dates[dates.length - 1],
      vol: volatility(returns),
      maxDrawdown: maxDrawdown(history),
      beta: benchmark.length ? olsBeta(returns, dailyReturns(benchmark)) : null,
      portfolioReturn: totalReturn(history),
      benchmarkReturn: benchmark.length ? totalReturn(benchmark) : null,
    },
  };
}
