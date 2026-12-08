import "server-only";

import { randomUUID } from "node:crypto";
import { all, get, migrateLotsFromPositions, run } from "./db";
import { cashEffect, lotTotals, type Lot, type LotDraft } from "./engine/lots";

type LotRow = { id: string; portfolio_id: string; ticker: string; side: string; shares: number; price: number; fees: number; note: string; at: string; created_at: string };

function toLot(row: LotRow): Lot & { portfolioId: string } {
  return {
    id: row.id,
    portfolioId: row.portfolio_id,
    ticker: row.ticker,
    side: row.side === "sell" ? "sell" : "buy",
    shares: Number(row.shares),
    price: Number(row.price),
    fees: Number(row.fees || 0),
    note: row.note || "",
    at: row.at,
    createdAt: row.created_at,
  };
}

/** Every transaction in a user's books, keyed by book kind. */
export async function loadUserLots(userId: string): Promise<(Lot & { portfolioId: string; book: "practice" | "real" })[]> {
  const rows = await all<LotRow & { kind: string }>(
    "select l.*, f.kind from lots l join portfolios f on f.id = l.portfolio_id where f.user_id = ? order by l.at desc, l.created_at desc",
    [userId],
  );
  return rows.map((row) => ({ ...toLot(row), book: row.kind === "real" ? "real" : "practice" }));
}

async function lotsFor(portfolioId: string, ticker: string): Promise<Lot[]> {
  const rows = await all<LotRow>("select * from lots where portfolio_id = ? and ticker = ?", [portfolioId, ticker]);
  return rows.map(toLot);
}

/** Rewrites the one positions row for (book, ticker) from its transactions: the totals everything else reads. */
export async function recomputePosition(portfolioId: string, ticker: string): Promise<void> {
  const totals = lotTotals(await lotsFor(portfolioId, ticker));
  if (totals.shares <= 1e-6) {
    await run("delete from positions where portfolio_id = ? and ticker = ?", [portfolioId, ticker]);
    return;
  }
  await run(
    `insert into positions (id, portfolio_id, ticker, shares, avg_cost, opened_at) values (?, ?, ?, ?, ?, ?)
     on conflict(portfolio_id, ticker) do update set shares = excluded.shares, avg_cost = excluded.avg_cost, opened_at = excluded.opened_at`,
    [randomUUID(), portfolioId, ticker, totals.shares, totals.avgCost, totals.firstDate],
  );
}

/** Would this set of transactions ever sell more than was held? */
export function oversells(lots: Lot[]): boolean {
  return lotTotals(lots).oversold !== null;
}

export type LotWrite = { ok: true } | { ok: false; error: string };

/**
 * Adds, changes, or removes one transaction. Practice books also move cash by the difference, and refuse a
 * change that would spend more cash than the book has. Nothing is written when a check fails.
 */
export async function writeLot(input: {
  portfolioId: string;
  kind: "practice" | "real";
  cash: number;
  before: Lot | null;
  after: LotDraft | null;
}): Promise<LotWrite> {
  const { portfolioId, kind, before, after } = input;
  const tickers = new Set([before?.ticker, after?.ticker].filter(Boolean) as string[]);
  for (const ticker of tickers) {
    const current = (await lotsFor(portfolioId, ticker)).filter((lot) => lot.id !== before?.id);
    const next = after && after.ticker === ticker ? [...current, { id: "new", createdAt: new Date().toISOString(), ...after }] : current;
    if (oversells(next)) return { ok: false, error: "That would sell more shares than you held on that date." };
  }
  let cashDelta = 0;
  if (kind === "practice") {
    cashDelta = (after ? cashEffect(after) : 0) - (before ? cashEffect(before) : 0);
    if (input.cash + cashDelta < -0.005) return { ok: false, error: "Not enough practice cash for that." };
  }
  if (before && after) {
    await run("update lots set ticker = ?, side = ?, shares = ?, price = ?, fees = ?, note = ?, at = ? where id = ? and portfolio_id = ?", [
      after.ticker, after.side, after.shares, after.price, after.fees, after.note, after.at, before.id, portfolioId,
    ]);
  } else if (after) {
    await run("insert into lots (id, portfolio_id, ticker, side, shares, price, fees, note, at, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", [
      randomUUID(), portfolioId, after.ticker, after.side, after.shares, after.price, after.fees, after.note, after.at, new Date().toISOString(),
    ]);
  } else if (before) {
    await run("delete from lots where id = ? and portfolio_id = ?", [before.id, portfolioId]);
  }
  if (cashDelta) await run("update portfolios set cash = cash + ? where id = ?", [cashDelta, portfolioId]);
  for (const ticker of tickers) await recomputePosition(portfolioId, ticker);
  return { ok: true };
}

/** A user's transaction by id, with its book, or null when it is not theirs. */
export async function findUserLot(userId: string, lotId: string) {
  const row = await get<LotRow & { kind: string; cash: number }>(
    "select l.*, f.kind, f.cash from lots l join portfolios f on f.id = l.portfolio_id where l.id = ? and f.user_id = ?",
    [lotId, userId],
  );
  if (!row) return null;
  return { lot: toLot(row), kind: (row.kind === "real" ? "real" : "practice") as "practice" | "real", cash: Number(row.cash), portfolioId: row.portfolio_id };
}

/**
 * Demo account: split two holdings into a couple of real-looking buys so the transaction view has something
 * to show. Same shares and average cost as before, so every total is unchanged. Runs once.
 */
async function demoLots(): Promise<void> {
  const done = await get("select id from lots where id = 'demo:AAPL:1'");
  if (done) return;
  const splits: [string, string, string, [number, number, string][]][] = [
    ["pf_real", "AAPL", "pos_r_AAPL", [[4, 185, "2026-03-12"], [2, 224, "2026-08-04"]]],
    ["pf_practice", "DAL", "pos_p_DAL", [[25, 52, "2026-09-02"], [15, 60, "2026-10-21"]]],
  ];
  for (const [portfolioId, ticker, positionId, parts] of splits) {
    const lots = await lotsFor(portfolioId, ticker);
    // Only when the holding is still the single starting lot the migration made.
    if (lots.length !== 1 || lots[0].id !== `mig:${positionId}`) continue;
    const want = parts.reduce((sum, [shares]) => sum + shares, 0);
    if (Math.abs(lots[0].shares - want) > 1e-6) continue;
    let index = 1;
    for (const [shares, price, at] of parts) {
      await run("insert or ignore into lots (id, portfolio_id, ticker, side, shares, price, fees, note, at, created_at) values (?, ?, ?, 'buy', ?, ?, 0, '', ?, ?)", [
        `demo:${ticker}:${index++}`, portfolioId, ticker, shares, price, at, new Date().toISOString(),
      ]);
    }
    await run("delete from lots where id = ?", [`mig:${positionId}`]);
    await recomputePosition(portfolioId, ticker);
  }
}

/** Called once per server start after seeding: existing holdings get their starting transaction. */
export async function finishLots(): Promise<void> {
  await migrateLotsFromPositions();
  await demoLots().catch(() => undefined);
}
