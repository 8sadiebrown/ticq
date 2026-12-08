import { io } from "next/cache";
import { COMPANIES, type Company } from "./catalog";
import { all, get } from "./db";
import type { UserRecord } from "./auth";
import { analyzeImpact, evaluatePredictions, portfolioToday, type Betas, type Edge, type StorySignal } from "./engine/impact";
import {
  allocation,
  buildInsights,
  cashInScope,
  dayPnl,
  diversificationScore,
  positionsInScope,
  resolveView,
  scopeLabel,
  totalPnl,
  totalReturn,
  } from "./engine/portfolio";
import { explainMove } from "./engine/market";
import { scoreImpact } from "./engine/stories";
import { NOT_ADVICE, type BookKind, type BookState, type PortfolioView, type UserBooks } from "./engine/types";
import { overlayFinnhub } from "./finnhub/overlay";
import type { LiveSources } from "./finnhub/merge";
import { bootstrap } from "./seed";
import { sectorMoves } from "./board";
import { cachedBars } from "./twelvedata";
import { computeRisk } from "./engine/risk";
import { getSubscriptions, readFeeds, subscribedStories } from "./premium";
import { loadUserLots } from "./lots-store";
import { getIndexes } from "./indexes";

type Doc<T> = { id: string; payload: T };

async function docs<T>(kind: string): Promise<Doc<T>[]> {
  const rows = await all<{ id: string; payload: string }>("select id, payload from documents where kind = ?", [kind]);
  return rows.map((row) => ({ id: row.id, payload: JSON.parse(row.payload) as T }));
}

/** Stories that do not depend on who is asking: real headlines only, minus per-user symbols. */
export async function loadSharedStories() {
  await io();
  await bootstrap();
  const overlaid = await overlayFinnhub({ quotes: {}, earnings: [], symbols: [] });
  const now = new Date();
  return [...overlaid.stories].sort(
    (a, b) => Number(Boolean(b.live)) - Number(Boolean(a.live)) || scoreImpact(b, now) - scoreImpact(a, now),
  );
}

export async function loadWorld(user: UserRecord, book?: string | null) {
  await io();
  await bootstrap();
  const [companyDocs, quoteRows, predictionDocs, betasRow, edgesRow, notesRow, notifications, rules, recapRow, watchRows, sectors] =
    await Promise.all([
      docs<Company>("company"),
      all<{ ticker: string; price: number; prev_close: number; volume: number; avg_volume: number }>("select * from quotes"),
      docs<{ userId: string; ticker: string; direction: "positive" | "negative" | "mixed"; return1d: number | null; return1w: number | null; story: string; madeOn: string }>("prediction"),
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
      get<{ payload: string }>("select payload from documents where kind = 'recap' and id = ?", [`${user.id}:latest`]),
      all<{ ticker: string }>("select ticker from watchlist where user_id = ? order by ticker", [user.id]),
      sectorMoves().catch(() => []),
    ]);

  // The catalog's price, cap, P/E and dividend numbers were samples; they are blanked here and filled from live data where a page has it.
  const companies = Object.fromEntries(companyDocs.map((row) => [row.payload.ticker, { ...row.payload, price: 0, marketCap: 0, pe: null as number | null, dividendYield: 0, annualDps: 0, employees: 0 }]));
  const books = await loadBooks(user.id);
  const prefs = booksFor(user, book);
  const positions = positionsInScope(books, prefs);
  const cash = cashInScope(books, prefs);
  const symbols = [
    ...new Set([...books.flatMap((item) => item.positions.map((position) => position.ticker)), ...watchRows.map((row) => row.ticker)]),
  ];
  // Stored quotes are the last real ones; fresh quotes replace them.
  const storedQuotes = Object.fromEntries(quoteRows.map((row) => [row.ticker, { ...row, live: false as boolean | undefined }]));
  const [overlaid, subscriptions, lots, indexes] = await Promise.all([
    overlayFinnhub({ quotes: storedQuotes, earnings: [], symbols: [...new Set([...symbols, "SPY"])] }),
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
  const heldTickers = positions.map((position) => position.ticker);
  const [barsByTicker, spyBars] = await Promise.all([cachedBars(heldTickers).catch(() => ({})), cachedBars(["SPY"]).then((rows) => rows.SPY).catch(() => undefined)]);
  const riskResult = computeRisk(positions, barsByTicker, spyBars);
  const history = riskResult.ok ? riskResult.history : [];
  const benchmark = riskResult.ok ? riskResult.benchmark : [];
  const insights = buildInsights({
    scopeLabel: scopeLabel(prefs),
    positions,
    quotes: quoteLite,
    sectorOf,
    targets: JSON.parse(user.target_allocation || "{}") as Record<string, number>,
    earnings: earnings
      .filter((row) => row.status === "upcoming" && positions.some((position) => position.ticker === row.ticker))
      .map((row) => ({ ticker: row.ticker, when: row.when })),
    dividends: [],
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

  const myPredictions = predictionDocs.map((row) => row.payload).filter((row) => row.userId === user.id);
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
      return { ...company, price: quote?.price ?? null, changePct: quote ? quote.price / quote.prev_close - 1 : null };
    }),
    stories,
    impact,
    today,
    insights,
    slices,
    score: diversificationScore(slices.map((slice) => slice.weight)),
    // Index funds come from getIndexes(), economy readings from FRED, and the other boards from loadBoard().
    indexes,
    sectors,
    earnings,
    sources,
    predictions: myPredictions,
    record: evaluatePredictions(myPredictions),
    notifications,
    rules,
    recap: recapRow ? JSON.parse(recapRow.payload) : null,
    history,
    benchmark,
    portReturn: history.length > 1 ? totalReturn(history) : 0,
    benchReturn: benchmark.length > 1 ? totalReturn(benchmark) : 0,
    risk: riskResult,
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
