import "server-only";
import type { UserRecord } from "./auth";
import { all } from "./db";
import { bookWeek, buildWeeklyRecap, type RecapBook, type WeekBar } from "./engine/portfolio";
import type { BookKind } from "./engine/types";
import { loadCalendar } from "./board";
import { cachedBars } from "./twelvedata";

async function userBooks(userId: string) {
  const portfolios = await all<{ id: string; kind: BookKind; cash: number }>("select id, kind, cash from portfolios where user_id = ?", [userId]);
  const positions = await all<{ portfolio_id: string; ticker: string; shares: number }>(
    "select p.portfolio_id, p.ticker, p.shares from positions p join portfolios f on f.id = p.portfolio_id where f.user_id = ?",
    [userId],
  );
  return portfolios.map((portfolio) => ({
    kind: portfolio.kind,
    cash: Number(portfolio.cash),
    positions: positions.filter((position) => position.portfolio_id === portfolio.id).map((position) => ({ ticker: position.ticker, shares: Number(position.shares) })),
  }));
}

/** The weekly recap computed now from the reader's current holdings and real stored prices. */
export async function liveWeeklyRecap(user: UserRecord, weekLabel: string) {
  const books = await userBooks(user.id);
  const tickers = [...new Set(books.flatMap((book) => book.positions.map((position) => position.ticker)))];
  const [bars, quoteRows, calendar] = await Promise.all([
    cachedBars(tickers).catch(() => ({}) as Record<string, WeekBar[]>),
    tickers.length
      ? all<{ ticker: string; price: number; prev_close: number }>(`select ticker, price, prev_close from quotes where ticker in (${tickers.map(() => "?").join(",")})`, tickers)
      : Promise.resolve([]),
    loadCalendar().catch(() => ({ events: [] as { title: string; date: string; importance: string }[] })),
  ]);
  const quotes = Object.fromEntries(quoteRows.map((row) => [row.ticker, { price: Number(row.price), prev_close: Number(row.prev_close) }]));
  const bookFor = (kind: BookKind): RecapBook | null => {
    if (kind === "practice" ? !user.use_practice : !user.use_real) return null;
    const book = books.find((item) => item.kind === kind);
    return bookWeek(kind, book?.positions ?? [], book?.cash ?? 0, bars, quotes);
  };
  const today = new Date().toISOString().slice(0, 10);
  return buildWeeklyRecap({
    weekLabel,
    practice: bookFor("practice"),
    real: bookFor("real"),
    events: calendar.events.filter((event) => event.date >= today && event.importance === "high").slice(0, 4).map((event) => ({ title: event.title, when: event.date.slice(0, 10) })),
  });
}
