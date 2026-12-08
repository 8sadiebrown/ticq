import { io } from "next/cache";
import { COMPANIES, type Company, type StoryDoc } from "./catalog";
import { all, get } from "./db";
import type { UserRecord } from "./auth";
import { analyzeImpact, evaluatePredictions, portfolioToday, type Betas, type Edge, type StorySignal } from "./engine/impact";
import {
  allocation,
  buildInsights,
  cashInScope,
  dailyReturns,
  dayPnl,
  diversificationScore,
  maxDrawdown,
  olsBeta,
  positionsInScope,
  resolveView,
  scopeLabel,
  totalPnl,
  totalReturn,
  volatility,
  } from "./engine/portfolio";
import { explainMove } from "./engine/market";
import { scoreImpact } from "./engine/stories";
import { NOT_ADVICE, type BookKind, type BookState, type PortfolioView, type UserBooks } from "./engine/types";
import { overlayFinnhub } from "./finnhub/overlay";
import type { LiveSources } from "./finnhub/merge";
import { bootstrap } from "./seed";
import { getSubscriptions, readFeeds, subscribedStories } from "./premium";
import { loadUserLots } from "./lots-store";
import { getIndexes } from "./indexes";

type Doc<T> = { id: string; payload: T };
const REAL_MARKET_IDS = new Set(["SPX", "NDX", "DJI", "RUT", "US2Y", "US10Y", "US30Y"]);
type Candle = { date: string; open: number; high: number; low: number; close: number; volume: number };

async function docs<T>(kind: string): Promise<Doc<T>[]> {
  const rows = await all<{ id: string; payload: string }>("select id, payload from documents where kind = ?", [kind]);
  return rows.map((row) => ({ id: row.id, payload: JSON.parse(row.payload) as T }));
}

/** Stories that do not depend on who is asking: the same list the brief starts from, minus per-user symbols. */
export async function loadSharedStories() {
  await io();
  await bootstrap();
  const storyDocs = await docs<StoryDoc & { publishedAt: string }>("story");
  const overlaid = await overlayFinnhub({ quotes: {}, stories: storyDocs.map((row) => row.payload), earnings: [], symbols: [] });
  const now = new Date();
  return [...overlaid.stories].sort(
    (a, b) => Number(Boolean(b.live)) - Number(Boolean(a.live)) || scoreImpact(b, now) - scoreImpact(a, now),
  );
}

export async function loadWorld(user: UserRecord, book?: string | null) {
  await io();
  await bootstrap();
  const [companyDocs, quoteRows, storyDocs, candleDocs, marketDocs, sectorDocs, calendarDocs, earningDocs, dividendDocs, filingDocs, predictionDocs, benchDoc, betasRow, edgesRow, notesRow, notifications, rules, clubRow, recapRow, watchRows] =
    await Promise.all([
      docs<Company>("company"),
      all<{ ticker: string; price: number; prev_close: number; volume: number; avg_volume: number }>("select * from quotes"),
      docs<StoryDoc & { publishedAt: string }>("story"),
      docs<Candle[]>("candles"),
      docs<{ symbol: string; name: string; group: string; price: number; changePct: number }>("market"),
      docs<{ name: string; changePct: number }>("sector"),
      docs<{ title: string; category: string; region: string; importance: string; previous: string | null; consensus: string | null; actual: string | null; why: string; startsAt: string }>("calendar"),
      docs<{ ticker: string; when: string; status: string; epsActual: string | null; epsEstimate: string | null; guidance: string | null; summary: string; live?: boolean }>("earnings"),
      docs<{ ticker: string; cashPerShare: number; exDate: string; payDate: string }>("dividend"),
      docs<{ ticker: string; form: string; title: string; filedAt: string; summary: string; url: string }>("filing"),
      docs<{ userId: string; ticker: string; direction: "positive" | "negative" | "mixed"; return1d: number | null; return1w: number | null; story: string; madeOn: string }>("prediction"),
      get<{ payload: string }>("select payload from documents where kind = 'benchmark' and id = 'SPY'"),
      get<{ value: string }>("select value from meta where key = 'betas'"),
      get<{ value: string }>("select value from meta where key = 'edges'"),
      get<{ value: string }>("select value from meta where key = 'exposure'"),
      all<{ id: string; ticker: string | null; title: string; body: string; read: number; created_at: string }>(
        "select * from notifications where user_id = ? order by created_at desc",
        [user.id],
      ),
      all<{ id: string; ticker: string; kind: string; threshold: number | null; forms: string | null; enabled: number }>(
        "select * from alert_rules where user_id = ? order by kind, ticker",
        [user.id],
      ),
      get<{ payload: string }>("select payload from documents where kind = 'club' and id = 'campus'"),
      get<{ payload: string }>("select payload from documents where kind = 'recap' and id = ?", [`${user.id}:latest`]),
      all<{ ticker: string }>("select ticker from watchlist where user_id = ? order by ticker", [user.id]),
    ]);

  const companies = Object.fromEntries(companyDocs.map((row) => [row.payload.ticker, row.payload]));
  const candleMap = Object.fromEntries(candleDocs.map((row) => [row.id, row.payload]));
  const books = await loadBooks(user.id);
  const prefs = booksFor(user, book);
  const positions = positionsInScope(books, prefs);
  const cash = cashInScope(books, prefs);
  const symbols = [
    ...new Set([...books.flatMap((item) => item.positions.map((position) => position.ticker)), ...watchRows.map((row) => row.ticker)]),
  ];
  const sampleQuotes = Object.fromEntries(quoteRows.map((row) => [row.ticker, { ...row, live: false as boolean | undefined }]));
  const sampleStories = storyDocs.map((row) => row.payload);
  const sampleEarnings = earningDocs.map((row) => row.payload);
  const [overlaid, subscriptions, lots, indexes] = await Promise.all([
    overlayFinnhub({ quotes: sampleQuotes, stories: sampleStories, earnings: sampleEarnings, symbols }),
    getSubscriptions(user.id),
    loadUserLots(user.id).catch(() => []),
    getIndexes().catch(() => []),
  ]);
  const feeds = await readFeeds(subscriptions);
  // Headlines from paywalled publishers this reader subscribes to (public headline + teaser only).
  const premium = subscribedStories(feeds.items) as unknown as typeof overlaid.stories;
  const quotes = overlaid.quotes;
  const sources: LiveSources = overlaid.sources;
  const stories = [...overlaid.stories, ...premium].sort(
    (a, b) => Number(Boolean(b.live)) - Number(Boolean(a.live)) || scoreImpact(b, new Date()) - scoreImpact(a, new Date()),
  );
  const earnings = overlaid.earnings;
  const betas = JSON.parse(betasRow?.value || "{}") as Betas;
  const edges = JSON.parse(edgesRow?.value || "[]") as Edge[];
  const exposureNotes = JSON.parse(notesRow?.value || "{}");
  const impact = analyzeImpact({
    stories,
    positions,
    edges,
    betas,
    quotes: Object.fromEntries(Object.entries(quotes).map(([ticker, row]) => [ticker, { price: row.price }])),
    exposureNotes,
  });
  const today = portfolioToday({ scopeLabel: scopeLabel(prefs), ranking: impact.ranking, summary: impact.summary });
  const sectorOf = (ticker: string) => companies[ticker]?.sector ?? "Other";
  const quoteLite = Object.fromEntries(Object.entries(quotes).map(([ticker, row]) => [ticker, { price: row.price, prevClose: row.prev_close }]));
  const sectors = sectorDocs.map((row) => row.payload);
  const history = seriesFor(positions, candleMap);
  const benchmark = benchDoc ? (JSON.parse(benchDoc.payload) as number[]) : [];
  const insights = buildInsights({
    scopeLabel: scopeLabel(prefs),
    positions,
    quotes: quoteLite,
    sectorOf,
    targets: JSON.parse(user.target_allocation || "{}") as Record<string, number>,
    earnings: earnings
      .filter((row) => row.status === "upcoming" && positions.some((position) => position.ticker === row.ticker))
      .map((row) => ({ ticker: row.ticker, when: row.when })),
    dividends: dividendDocs
      .map((row) => row.payload)
      .filter((row) => positions.some((position) => position.ticker === row.ticker))
      .map((row) => ({ ticker: row.ticker, when: row.exDate })),
    newsLines: today.lines,
    asOf: new Date().toISOString(),
    history,
    benchmarkHistory: benchmark,
  });
  const slices = allocation(positions, quoteLite, sectorOf);
  const holdings = positions
    .map((position) => {
      const quote = quotes[position.ticker];
      const company = companies[position.ticker];
      const changePct = quote ? quote.price / quote.prev_close - 1 : 0;
      const chains = impact.chains
        .filter((chain) => chain.ticker === position.ticker)
        .sort((a, b) => Math.abs(b.estimatedDollar) - Math.abs(a.estimatedDollar));
      return {
        ...position,
        price: quote?.price ?? 0,
        prevClose: quote?.prev_close ?? 0,
        changePct,
        day: quote ? dayPnl(position, { price: quote.price, prevClose: quote.prev_close }) : 0,
        total: quote ? totalPnl(position, { price: quote.price, prevClose: quote.prev_close }) : 0,
        value: quote ? position.shares * quote.price : 0,
        name: company?.name ?? position.ticker,
        sector: company?.sector ?? "Other",
        move: explainMove({
          ticker: position.ticker,
          changePct,
          chains,
          live: Boolean(quote?.live),
          sectorChange: sectors.find((sector) => sector.name === company?.sector)?.changePct,
        }),
        chains,
      };
    })
    .sort((a, b) => b.value - a.value);

  const practice = books.find((bookState) => bookState.kind === "practice");
  const view = resolveView(prefs);
  const scopeBooks = new Set<BookKind>(view === "combined" ? ["practice", "real"] : [view]);
  const scopedLots = lots.filter((lot) => scopeBooks.has(lot.book) && (lot.book === "practice" ? prefs.usePractice : prefs.useReal));
  const realHoldings = books.find((bookState) => bookState.kind === "real")?.positions.length ?? 0;
  /**
   * "How this affects your portfolio" only appears for a reader with real holdings or a started practice
   * portfolio. Everyone else gets the market essentials and ideas worth watching.
   */
  const personal = (prefs.useReal && realHoldings > 0) || (prefs.usePractice && Boolean(practice));
  const practiceEquity = practice
    ? practice.cash + practice.positions.reduce((sum, position) => sum + position.shares * (quotes[position.ticker]?.price ?? 0), 0)
    : 0;

  return {
    user,
    prefs,
    personal,
    hasPracticeBook: Boolean(practice),
    subscriptions,
    staleFeeds: feeds.stale,
    lots: scopedLots,
    positions,
    view: resolveView(prefs),
    label: scopeLabel(prefs),
    both: Boolean(user.use_practice) && Boolean(user.use_real),
    cash,
    equity: cash.total + holdings.reduce((sum, row) => sum + row.value, 0),
    practiceEquity,
    practiceReturn: practice ? practiceEquity / 10000 - 1 : null,
    holdings,
    quotes,
    companies,
    universe: COMPANIES.map((company) => {
      const quote = quotes[company.ticker];
      const price = quote?.price ?? company.price;
      const prev = quote?.prev_close ?? price;
      return { ...company, price, changePct: price / prev - 1 };
    }),
    stories,
    impact,
    today,
    insights,
    slices,
    score: diversificationScore(slices.map((slice) => slice.weight)),
    // Rows with real sources (index funds, Treasury yields) come from getIndexes() and FRED; what is left here is sample.
    indexes,
    markets: marketDocs.map((row) => row.payload).filter((row) => !REAL_MARKET_IDS.has(row.symbol)),
    sectors,
    calendar: calendarDocs.map((row) => row.payload).sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    earnings,
    sources,
    dividends: dividendDocs.map((row) => row.payload),
    filings: filingDocs.map((row) => row.payload),
    predictions: predictionDocs.map((row) => row.payload),
    record: evaluatePredictions(predictionDocs.map((row) => row.payload)),
    notifications,
    rules,
    club: clubRow ? (JSON.parse(clubRow.payload) as { name: string; code: string; members: { name: string; returnPct: number }[] }) : null,
    recap: recapRow ? JSON.parse(recapRow.payload) : null,
    history,
    benchmark,
    portReturn: history.length > 1 ? totalReturn(history) : 0,
    benchReturn: benchmark.length > 1 ? totalReturn(benchmark) : 0,
    risk: {
      vol: volatility(dailyReturns(history)),
      dd: maxDrawdown(history),
      beta: benchmark.length ? olsBeta(dailyReturns(history), dailyReturns(benchmark)) : 0,
    },
    watch: watchRows.map((row) => row.ticker),
    advice: NOT_ADVICE,
    betas,
    /** Impact chains for stories outside today's feed (a past brief), against today's holdings. */
    chainsFor: (extra: StorySignal[]) =>
      analyzeImpact({
        stories: extra,
        positions,
        edges,
        betas,
        quotes: Object.fromEntries(Object.entries(quotes).map(([ticker, row]) => [ticker, { price: row.price }])),
        exposureNotes,
      }).chains,
  };
}

export type World = Awaited<ReturnType<typeof loadWorld>>;

async function loadBooks(userId: string): Promise<BookState[]> {
  const portfolios = await all<{ id: string; kind: BookKind; cash: number }>("select id, kind, cash from portfolios where user_id = ?", [userId]);
  const positions = await all<{ portfolio_id: string; ticker: string; shares: number; avg_cost: number; opened_at: string | null }>(
    "select p.portfolio_id, p.ticker, p.shares, p.avg_cost, p.opened_at from positions p join portfolios f on f.id = p.portfolio_id where f.user_id = ?",
    [userId],
  );
  return portfolios.map((portfolio) => ({
    kind: portfolio.kind,
    cash: Number(portfolio.cash),
    positions: positions
      .filter((position) => position.portfolio_id === portfolio.id)
      .map((position) => ({
        ticker: position.ticker,
        shares: Number(position.shares),
        avgCost: Number(position.avg_cost),
        book: portfolio.kind,
        openedAt: position.opened_at ?? undefined,
      })),
  }));
}

export function booksFor(user: UserRecord, requested?: string | null): UserBooks {
  const view: PortfolioView =
    requested === "practice" || requested === "real" || requested === "combined" ? requested : user.portfolio_view;
  return { usePractice: Boolean(user.use_practice), useReal: Boolean(user.use_real), view };
}

function seriesFor(positions: { ticker: string; shares: number }[], candles: Record<string, Candle[]>): number[] {
  const lengths = positions.map((position) => candles[position.ticker]?.length ?? 0).filter((length) => length > 0);
  if (lengths.length === 0) return [];
  const length = Math.min(...lengths);
  const values: number[] = [];
  for (let i = 0; i < length; i++) {
    let total = 0;
    for (const position of positions) {
      const series = candles[position.ticker];
      if (!series) continue;
      total += position.shares * series[series.length - length + i].close;
    }
    values.push(total);
  }
  return values;
}
