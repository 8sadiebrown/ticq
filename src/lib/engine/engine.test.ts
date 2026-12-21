import { describe, expect, it } from "vitest";
import {
  greetingForHour,
  isMorningBriefDue,
  isQuietHours,
  isWeeklyRecapDue,
  localDateKeyInZone,
  zonedTimeToUtc,
} from "./time";
import { canonicalUrl, dedupeStories, rankStories, scoreImpact } from "./stories";
import { navigationForUser, routesForUser, suggestedLessonSlugs } from "./routes";
import {
  activeBooks,
  allocation,
  applyTrade,
  buildInsights,
  bookWeek,
  buildWeeklyRecap,
  weekMove,
  cashInScope,
  diversificationScore,
  maxDrawdown,
  olsBeta,
  parseHoldingsCsv,
  positionsInScope,
  projectAnnualIncome,
  resolveView,
  settleDividend,
  totalPnl,
  volatility,
} from "./portfolio";
import { analyzeImpact, evaluatePredictions, isHit, parseImpactLlm, portfolioToday, recoverBetas } from "./impact";
import { evaluateAlerts } from "./alerts";
import {
  buildBriefScripts,
  compoundGrowth,
  explainMove,
  generateDailyQuiz,
  macd,
  nextStreak,
  rsi,
  scoreQuiz,
  screenStocks,
  sma,
  wordCount,
} from "./market";
import { brokerageOptions, fallbackSummary, mapFinnhubNews, newsProviderIds, parseRss, parseSummaryJson, summarizeStory } from "./providers";
import { splitGlossary } from "./glossary";
import type { BookState, UserBooks } from "./types";

const channels = { inApp: true, push: true, email: true };

describe("time zones", () => {
  it("puts 7:00 New York on different UTC hours across DST", () => {
    const winter = zonedTimeToUtc({ year: 2026, month: 1, day: 15, hour: 7 }, "America/New_York");
    const summer = zonedTimeToUtc({ year: 2026, month: 7, day: 15, hour: 7 }, "America/New_York");
    expect(winter.toISOString()).toBe("2026-01-15T12:00:00.000Z");
    expect(summer.toISOString()).toBe("2026-07-15T11:00:00.000Z");
    expect(isMorningBriefDue(winter, "America/New_York")).toBe(true);
    expect(isMorningBriefDue(new Date(winter.getTime() - 60_000), "America/New_York")).toBe(false);
    expect(isMorningBriefDue(new Date(winter.getTime() + 15 * 60_000), "America/New_York")).toBe(false);
  });

  it("delivers India at 01:30 UTC and Sunday recap after the US fall-back", () => {
    const india = zonedTimeToUtc({ year: 2026, month: 12, day: 8, hour: 7 }, "Asia/Kolkata");
    expect(india.toISOString()).toBe("2026-12-08T01:30:00.000Z");
    expect(isMorningBriefDue(india, "Asia/Kolkata")).toBe(true);
    const recap = zonedTimeToUtc({ year: 2026, month: 11, day: 1, hour: 18 }, "America/New_York");
    expect(recap.toISOString()).toBe("2026-11-01T23:00:00.000Z");
    expect(isWeeklyRecapDue(recap, "America/New_York")).toBe(true);
    expect(isWeeklyRecapDue(recap, "Europe/London")).toBe(false);
    expect(localDateKeyInZone(india, "Asia/Kolkata")).toBe("2026-12-08");
  });

  it("greets from the local hour, not from the 7am edition", () => {
    expect(greetingForHour(7)).toBe("Good morning");
    expect(greetingForHour(11)).toBe("Good morning");
    expect(greetingForHour(12)).toBe("Good afternoon");
    expect(greetingForHour(16)).toBe("Good afternoon");
    expect(greetingForHour(18)).toBe("Good evening");
  });

  it("treats quiet hours that cross midnight as quiet", () => {
    const late = zonedTimeToUtc({ year: 2026, month: 5, day: 4, hour: 22, minute: 5 }, "America/Chicago");
    const morning = zonedTimeToUtc({ year: 2026, month: 5, day: 5, hour: 6, minute: 30 }, "America/Chicago");
    const noon = zonedTimeToUtc({ year: 2026, month: 5, day: 5, hour: 12 }, "America/Chicago");
    expect(isQuietHours(late, "America/Chicago", 22, 7)).toBe(true);
    expect(isQuietHours(morning, "America/Chicago", 22, 7)).toBe(true);
    expect(isQuietHours(noon, "America/Chicago", 22, 7)).toBe(false);
  });
});

describe("ranking and dedupe", () => {
  const now = new Date("2026-12-08T12:00:00Z");
  const fed = {
    headline: "Federal Reserve officials signal patience on rate cuts",
    summary: "The Federal Reserve is in no rush.",
    url: "https://example.com/fed?utm_source=rss",
    source: "Fed",
    sourceTier: 5,
    publishedAt: "2026-12-08T11:00:00Z",
    tickers: ["JPM"],
    regions: ["United States"],
  };
  const fedCopy = {
    ...fed,
    source: "Blog",
    sourceTier: 1,
    url: "https://example.com/fed/",
    headline: "Fed officials signal patience on interest rate cuts",
  };
  const oil = {
    headline: "Airline catering menu adds a snack",
    summary: "A minor product note.",
    url: "https://example.com/snack",
    source: "Wire",
    sourceTier: 2,
    publishedAt: "2026-12-01T11:00:00Z",
  };

  it("keeps the higher-tier copy and ranks the Fed story above a stale product note", () => {
    const unique = dedupeStories([fedCopy, fed, oil]);
    expect(unique).toHaveLength(2);
    expect(unique[0].source).toBe("Fed");
    expect(canonicalUrl(fed.url)).toBe(canonicalUrl(fedCopy.url));
    expect(scoreImpact(fed, now)).toBeGreaterThan(scoreImpact(oil, now));
    const ranked = rankStories([oil, fed], { now, holdings: ["JPM"], regions: ["United States"] });
    expect(ranked[0].headline).toContain("Federal Reserve");
    expect(ranked[0].rankScore).toBeGreaterThan(ranked[0].impactScore);
  });
});

describe("routes stay available for every user", () => {
  const people = [
    { experience: "new" as const, usePractice: true, useReal: false },
    { experience: "professional" as const, usePractice: false, useReal: true },
    { experience: "learning" as const, usePractice: true, useReal: true },
  ];

  it("returns the same routes and navigation regardless of experience or books", () => {
    const lists = people.map((person) => routesForUser(person));
    expect(lists[0]).toEqual(lists[1]);
    expect(lists[1]).toEqual(lists[2]);
    for (const person of people) {
      const nav = navigationForUser(person);
      expect(nav.primary.map((item) => item.href)).toEqual([
        "/brief",
        "/markets",
        "/portfolio",
        "/watchlist",
        "/learn",
      ]);
      expect(nav.routes).toContain("/portfolio/impact");
      expect(nav.routes).toContain("/charts");
      expect(nav.routes).toContain("/screener");
      expect(nav.routes).toContain("/alerts");
      expect(nav.routes).toContain("/quiz");
      expect(nav.routes).toContain("/interview");
    }
    expect(suggestedLessonSlugs("new")).not.toEqual(suggestedLessonSlugs("professional"));
  });
});

function books(): BookState[] {
  return [
    {
      kind: "practice",
      cash: 1000,
      positions: [
        { ticker: "DAL", shares: 20, avgCost: 40, book: "practice", openedAt: "2026-01-01" },
        { ticker: "NVDA", shares: 4, avgCost: 100, book: "practice", openedAt: "2026-10-01" },
      ],
    },
    {
      kind: "real",
      cash: 0,
      positions: [
        { ticker: "AAPL", shares: 6, avgCost: 150, book: "real", openedAt: "2026-01-01" },
        { ticker: "NKE", shares: 10, avgCost: 100, book: "real", openedAt: "2026-01-01" },
      ],
    },
  ];
}

describe("portfolio scope, trades, and math", () => {
  it("covers practice-only, real-only, and combined books", () => {
    const all = books();
    const practice: UserBooks = { usePractice: true, useReal: false, view: "combined" };
    const real: UserBooks = { usePractice: false, useReal: true, view: "practice" };
    const bothSeparate: UserBooks = { usePractice: true, useReal: true, view: "practice" };
    const bothCombined: UserBooks = { usePractice: true, useReal: true, view: "combined" };
    expect(resolveView(practice)).toBe("practice");
    expect(positionsInScope(all, practice).map((p) => p.ticker)).toEqual(["DAL", "NVDA"]);
    expect(resolveView(real)).toBe("real");
    expect(positionsInScope(all, real).map((p) => p.ticker)).toEqual(["AAPL", "NKE"]);
    expect(positionsInScope(all, bothSeparate).map((p) => p.ticker)).toEqual(["DAL", "NVDA"]);
    const combined = positionsInScope(all, bothCombined);
    expect(combined.map((p) => p.ticker)).toEqual(["AAPL", "DAL", "NKE", "NVDA"]);
    expect(cashInScope(all, bothCombined).total).toBe(1000);
    expect(activeBooks(practice)).toEqual(["practice"]);
  });

  it("merges a ticker held in both books with weighted cost", () => {
    const both: BookState[] = [
      { kind: "practice", cash: 0, positions: [{ ticker: "AAPL", shares: 2, avgCost: 100, book: "practice" }] },
      { kind: "real", cash: 0, positions: [{ ticker: "AAPL", shares: 2, avgCost: 200, book: "real" }] },
    ];
    const [row] = positionsInScope(both, { usePractice: true, useReal: true, view: "combined" });
    expect(row.shares).toBe(4);
    expect(row.avgCost).toBe(150);
    expect(row.books).toEqual(["practice", "real"]);
  });

  it("buys, averages, and sells with shared fill rules", () => {
    let book: BookState = { kind: "practice", cash: 2000, positions: [] };
    const first = applyTrade(book, { side: "buy", ticker: "dal", shares: 10, price: 50 });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    book = first.book;
    expect(book.cash).toBe(1500);
    expect(book.positions[0].avgCost).toBe(50);
    const second = applyTrade(book, { side: "buy", ticker: "DAL", shares: 10, price: 70 });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    book = second.book;
    expect(book.positions[0].avgCost).toBe(60);
    const broke = applyTrade(book, { side: "buy", ticker: "DAL", shares: 100, price: 50 });
    expect(broke.ok).toBe(false);
    const sold = applyTrade(book, { side: "sell", ticker: "DAL", shares: 10, price: 80 });
    expect(sold.ok).toBe(true);
    if (!sold.ok) return;
    expect(sold.realized).toBe(200);
    expect(sold.book.positions[0].shares).toBe(10);
    const tooMany = applyTrade(sold.book, { side: "sell", ticker: "DAL", shares: 11, price: 80 });
    expect(tooMany.ok).toBe(false);
  });

  it("computes P&L, allocation, risk, csv, and simulated dividends", () => {
    const position = { ticker: "NKE", shares: 10, avgCost: 100, books: ["real" as const] };
    expect(totalPnl(position, { price: 80, prevClose: 82 })).toBe(-200);
    const slices = allocation(
      [
        { ticker: "AAPL", shares: 1, avgCost: 1, books: ["real"] },
        { ticker: "XOM", shares: 1, avgCost: 1, books: ["real"] },
      ],
      { AAPL: { price: 75, prevClose: 70 }, XOM: { price: 25, prevClose: 20 } },
      (ticker) => (ticker === "XOM" ? "Energy" : "Tech"),
    );
    expect(slices.reduce((sum, slice) => sum + slice.weight, 0)).toBeCloseTo(1);
    expect(diversificationScore([0.5, 0.5])).toBe(50);
    const prices = [10, 12, 9, 11];
    expect(maxDrawdown(prices)).toBeCloseTo(9 / 12 - 1);
    expect(volatility([0.01, -0.01, 0.01, -0.01])).toBeGreaterThan(0);
    expect(olsBeta([0.2, 0.4, 0.6], [0.1, 0.2, 0.3])).toBeCloseTo(2);
    const csv = parseHoldingsCsv("ticker,shares,cost_basis,purchase_date\nAAPL,3,180,2024-01-02\nbad,0,1,x");
    expect(csv.rows).toEqual([{ ticker: "AAPL", shares: 3, costBasis: 180, purchaseDate: "2024-01-02" }]);
    expect(csv.errors).toHaveLength(1);
    const practice: BookState = {
      kind: "practice",
      cash: 10,
      positions: [{ ticker: "XOM", shares: 4, avgCost: 90, book: "practice" }],
    };
    const real: BookState = { ...practice, kind: "real", cash: 10 };
    expect(settleDividend(practice, { ticker: "XOM", cashPerShare: 1.25, payDate: "2026-12-01" }).book.cash).toBe(15);
    expect(settleDividend(real, { ticker: "XOM", cashPerShare: 1.25, payDate: "2026-12-01" }).income).toBe(5);
    expect(settleDividend(real, { ticker: "XOM", cashPerShare: 1.25, payDate: "2026-12-01" }).book.cash).toBe(10);
    expect(projectAnnualIncome([{ ticker: "XOM", shares: 4, avgCost: 1, books: ["practice"] }], { XOM: 3 })[0].income).toBe(12);
  });

  it("writes insights without advice language and builds recaps for each book mix", () => {
    const insights = buildInsights({
      scopeLabel: "Practice portfolio",
      positions: [{ ticker: "DAL", shares: 10, avgCost: 100, books: ["practice"], openedAt: "2026-01-01" }],
      quotes: { DAL: { price: 80, prevClose: 82 } },
      sectorOf: () => "Industrials",
      asOf: "2026-12-08",
      targets: { Industrials: 0.4 },
      history: [100, 110, 90, 95],
      benchmarkHistory: [100, 101, 102, 103],
    });
    const blob = insights.map((item) => `${item.takeaway} ${item.detail}`).join(" ");
    expect(blob.toLowerCase()).not.toMatch(/you should (buy|sell)/);
    expect(blob.toLowerCase()).not.toContain("guaranteed return");
    expect(insights.some((item) => item.id === "diversification")).toBe(true);
    expect(insights.some((item) => item.id.startsWith("tlh"))).toBe(true);
    const onlyPractice = buildWeeklyRecap({
      weekLabel: "Dec 7",
      practice: { kind: "practice", returnPct: 0.02, movers: [{ ticker: "DAL", changePct: 0.03 }] },
      real: null,
      events: [],
    });
    expect(onlyPractice.sections.map((section) => section.label)).toEqual(["Practice portfolio"]);
    const onlyReal = buildWeeklyRecap({
      weekLabel: "Dec 7",
      practice: null,
      real: { kind: "real", returnPct: -0.01, movers: [] },
      events: [{ title: "CPI", when: "Wed" }],
    });
    expect(onlyReal.sections).toHaveLength(1);
    expect(onlyReal.detail).toContain("CPI");
    const both = buildWeeklyRecap({
      weekLabel: "Dec 7",
      practice: { kind: "practice", returnPct: 0.01, movers: [] },
      real: { kind: "real", returnPct: 0.02, movers: [] },
      events: [],
    });
    expect(both.sections).toHaveLength(2);
  });
});

describe("news impact engine", () => {
  const edges = [
    { from: "TSM", to: "AVGO", kind: "customer" as const, passThrough: 0.5, note: "TSMC makes chips AVGO sells." },
    { from: "AVGO", to: "NVDA", kind: "supplier" as const, passThrough: 0.4, note: "A tighter supply chain can slow Nvidia." },
    { from: "NFLX", to: "DIS", kind: "competitor" as const, passThrough: -0.3, note: "Streaming rivals split viewer time." },
  ];

  it("walks a two-hop supply chain and prices the dollar exposure", () => {
    const result = analyzeImpact({
      stories: [
        {
          id: "tsm",
          headline: "TSMC packaging stays tight",
          takeaway: "A key chip supplier is capacity constrained.",
          meansForYou: "Gadgets that need those chips can face delays.",
          horizon: "weeks",
          direct: [{ ticker: "TSM", returnShock: -0.04, note: "TSMC said advanced packaging is tight." }],
          factors: [],
        },
      ],
      positions: [{ ticker: "NVDA", shares: 10, avgCost: 100, books: ["practice"] }],
      edges,
      betas: {},
      quotes: { NVDA: { price: 100 } },
    });
    expect(result.chains).toHaveLength(1);
    expect(result.chains[0].estimatedReturn).toBeCloseTo(-0.04 * 0.5 * 0.4);
    expect(result.chains[0].estimatedDollar).toBeCloseTo(10 * 100 * -0.008);
    expect(result.chains[0].channel).toBe("relationship");
    expect(result.chains[0].mechanism).toBe("A tighter supply chain can slow Nvidia.");
    expect(result.chains[0].you).toBe("Your 10 practice shares: about -$8.");
    expect(result.chains[0].takeaway).toBe("A tighter supply chain can slow Nvidia. Your 10 practice shares: about -$8.");
    expect(result.chains[0].detail).not.toMatch(/not advice|not a forecast/);
  });

  it("uses computed betas for factor dollars and ranks holdings", () => {
    const betas = recoverBetas(
      { DAL: [0.02, -0.01, 0.015, -0.005], XOM: [-0.01, 0.02, -0.008, 0.01] },
      { oil: [-0.02, 0.03, -0.02, 0.025], market: [0.01, 0.01, 0.01, 0.01] },
    );
    expect(betas.DAL.oil).toBeLessThan(0);
    expect(betas.XOM.oil).toBeGreaterThan(0);
    const shock = 0.04;
    const result = analyzeImpact({
      stories: [
        {
          id: "oil",
          headline: "OPEC cuts supply",
          takeaway: "Oil producers plan to pump less.",
          meansForYou: "Gasoline and airfare can get more expensive.",
          horizon: "days",
          direct: [],
          factors: [{ factor: "oil", shock, note: "A supply cut points to higher oil prices." }],
        },
      ],
      positions: [
        { ticker: "DAL", shares: 20, avgCost: 40, books: ["practice"] },
        { ticker: "XOM", shares: 10, avgCost: 90, books: ["real"] },
      ],
      edges: [],
      betas,
      quotes: { DAL: { price: 50 }, XOM: { price: 100 } },
      exposureNotes: { DAL: { oil: "Jet fuel is one of Delta's biggest costs." } },
    });
    const dal = result.chains.find((chain) => chain.ticker === "DAL");
    const xom = result.chains.find((chain) => chain.ticker === "XOM");
    expect(dal?.estimatedReturn).toBeCloseTo(shock * (betas.DAL.oil ?? 0));
    expect(dal?.estimatedDollar).toBeCloseTo(20 * 50 * (dal?.estimatedReturn ?? 0));
    expect(xom?.estimatedDollar).toBeGreaterThan(0);
    expect(dal?.detail).toContain("Beta");
    expect(dal?.takeaway.toLowerCase()).not.toContain("beta");
    expect(result.ranking[0].ticker).toBe(
      Math.abs(xom?.estimatedDollar ?? 0) >= Math.abs(dal?.estimatedDollar ?? 0) ? "XOM" : "DAL",
    );
    const today = portfolioToday({
      scopeLabel: "Practice + real, combined",
      ranking: result.ranking,
      summary: result.summary,
    });
    expect(today.lines.length).toBeGreaterThan(0);
    expect(today.takeaway).toContain("combined");
  });

  it("nets conflicting paths as mixed and keeps the larger path when they agree", () => {
    const conflict = analyzeImpact({
      stories: [
        {
          id: "mix",
          headline: "Mixed tape",
          takeaway: "Two forces pull in different directions.",
          meansForYou: "Household budgets care about both jobs and fuel.",
          horizon: "days",
          direct: [{ ticker: "DAL", returnShock: 0.02, note: "Bookings look firm." }],
          factors: [{ factor: "oil", shock: 0.05, note: "Fuel costs are jumping." }],
        },
      ],
      positions: [{ ticker: "DAL", shares: 10, avgCost: 40, books: ["practice"] }],
      edges: [],
      betas: { DAL: { oil: -0.6 } },
      quotes: { DAL: { price: 50 } },
    });
    expect(conflict.chains[0].direction).toBe("mixed");
    expect(conflict.chains[0].estimatedReturn).toBeCloseTo(0.02 + 0.05 * -0.6);

    const agree = analyzeImpact({
      stories: [
        {
          id: "same",
          headline: "Fuel and a warning",
          takeaway: "Costs are up.",
          meansForYou: "Trips can cost more.",
          horizon: "days",
          direct: [{ ticker: "DAL", returnShock: -0.03, note: "Delta warned on fuel." }],
          factors: [{ factor: "oil", shock: 0.02, note: "Oil is higher." }],
        },
      ],
      positions: [{ ticker: "DAL", shares: 10, avgCost: 1, books: ["real"] }],
      edges: [],
      betas: { DAL: { oil: -0.5 } },
      quotes: { DAL: { price: 40 } },
    });
    expect(agree.chains[0].estimatedReturn).toBeCloseTo(-0.03);
    expect(agree.chains[0].confidence).toBeGreaterThan(0.88);
  });

  it("scores a track record against later returns", () => {
    const stats = evaluatePredictions([
      { direction: "positive", return1d: 0.01, return1w: 0.02 },
      { direction: "positive", return1d: 0.03, return1w: -0.01 },
      { direction: "negative", return1d: 0.02, return1w: -0.03 },
      { direction: "positive", return1d: 0.0001, return1w: null },
      { direction: "mixed", return1d: 0.004, return1w: 0.02 },
    ]);
    expect(isHit("positive", 0.0001)).toBeNull();
    expect(stats.day).toEqual({ hits: 3, scored: 4, accuracy: 0.75 });
    expect(stats.week.scored).toBe(4);
    expect(parseImpactLlm('sure {"takeaway":"Oil up.","steps":["OPEC cuts"]}')).toEqual({
      takeaway: "Oil up.",
      steps: ["OPEC cuts"],
    });
    expect(parseImpactLlm("not json")).toBeNull();
  });
});

describe("alerts follow the book in scope and quiet hours", () => {
  const base = {
    watchlist: [] as string[],
    quotes: {
      DAL: { price: 40, changePct: -0.04, volume: 100, avgVolume: 10 },
      AAPL: { price: 200, changePct: 0.01 },
    },
    events: [{ id: "e1", ticker: "AAPL", kind: "filing" as const, form: "8-K" }],
    impacts: [
      { ticker: "DAL", confidence: 0.8, magnitude: 70, direction: "negative" as const, summary: "Fuel costs." },
      { ticker: "DAL", confidence: 0.4, magnitude: 10, direction: "negative" as const, summary: "Too weak." },
    ],
    alreadyFired: [] as string[],
    now: new Date("2026-05-05T17:00:00Z"),
    timeZone: "America/Chicago",
    quietStart: 22,
    quietEnd: 7,
    channels,
  };

  it("fires practice impact and price alerts only for names in that book", () => {
    const practice = evaluateAlerts({
      ...base,
      positions: [{ ticker: "DAL", shares: 20, avgCost: 40, books: ["practice"] }],
      rules: [
        { id: "impact", ticker: "DAL", kind: "news_impact" },
        { id: "move", ticker: "DAL", kind: "pct_move", threshold: 0.03 },
        { id: "file", ticker: "AAPL", kind: "filing", forms: ["8-K"] },
      ],
    });
    expect(practice.map((alert) => alert.ruleId).sort()).toEqual(["impact", "move"]);
    expect(practice.every((alert) => alert.ticker === "DAL")).toBe(true);
    expect(practice[0].title.startsWith("Ticq")).toBe(true);
  });

  it("fires real-book filings and combined scope sees both", () => {
    const real = evaluateAlerts({
      ...base,
      positions: [{ ticker: "AAPL", shares: 1, avgCost: 1, books: ["real"] }],
      rules: [{ id: "file", ticker: "*", kind: "filing", forms: ["8-K"] }],
    });
    expect(real).toHaveLength(1);
    expect(real[0].ticker).toBe("AAPL");
    const both = evaluateAlerts({
      ...base,
      positions: [
        { ticker: "DAL", shares: 1, avgCost: 1, books: ["practice"] },
        { ticker: "AAPL", shares: 1, avgCost: 1, books: ["real"] },
      ],
      rules: [
        { id: "impact", ticker: "*", kind: "news_impact" },
        { id: "file", ticker: "*", kind: "filing", forms: ["8-K"] },
      ],
    });
    expect(both.map((alert) => alert.ticker).sort()).toEqual(["AAPL", "DAL"]);
  });

  it("keeps the in-app alert during quiet hours and holds push and email", () => {
    const quietNow = zonedTimeToUtc({ year: 2026, month: 5, day: 4, hour: 23 }, "America/Chicago");
    const alerts = evaluateAlerts({
      ...base,
      now: quietNow,
      positions: [{ ticker: "DAL", shares: 1, avgCost: 1, books: ["practice"] }],
      rules: [{ id: "move", ticker: "DAL", kind: "pct_move", threshold: 0.03 }],
    });
    expect(alerts[0].channels).toEqual(["in_app"]);
    expect(alerts[0].deferred).toBe(true);
  });
});

describe("calculator, indicators, quiz, and brief script", () => {
  it("compounds a monthly contribution without calling it a forecast", () => {
    const flat = compoundGrowth({ initial: 100, monthly: 0, years: 1, annualReturn: 0 });
    expect(flat.futureValue).toBe(100);
    const saved = compoundGrowth({ monthly: 100, years: 1, annualReturn: 0 });
    expect(saved.futureValue).toBe(1200);
    const grown = compoundGrowth({ monthly: 100, years: 1, annualReturn: 0.12 });
    expect(grown.futureValue).toBeGreaterThan(1200);
    expect(grown.growth).toBeCloseTo(grown.futureValue - grown.contributed);
    expect(grown.assumptions.join(" ").toLowerCase()).toContain("not a forecast");
  });

  it("computes SMA, RSI, and MACD", () => {
    const values = [1, 2, 3, 4, 5];
    expect(sma(values, 3)[2]).toBeCloseTo(2);
    expect(sma(values, 3)[4]).toBeCloseTo(4);
    const trend = Array.from({ length: 30 }, (_, i) => 100 + i);
    expect(rsi(trend, 14).at(-1)).toBe(100);
    const oscillator = macd(trend);
    expect(oscillator.macd.at(-1)).not.toBeNull();
  });

  it("filters a screener and builds a stable 3-question quiz", () => {
    const rows = screenStocks(
      [
        { ticker: "AAPL", name: "Apple", sector: "Technology", marketCap: 3e12, pe: 30, dividendYield: 0.005, changePct: 0.01 },
        { ticker: "XOM", name: "Exxon", sector: "Energy", marketCap: 4e11, pe: 12, dividendYield: 0.03, changePct: -0.02 },
      ],
      { sector: "Energy", maxPe: 15, minYield: 0.02 },
    );
    expect(rows.map((row) => row.ticker)).toEqual(["XOM"]);
    const stories = [
      { id: "a", headline: "Oil rises", takeaway: "Fuel may cost more.", category: "commodities", tickers: ["XOM"], sentiment: "negative" },
      { id: "b", headline: "Fed waits", takeaway: "Borrowing costs stay high.", category: "rates", tickers: ["JPM"], sentiment: "mixed" },
      { id: "c", headline: "Netflix raises prices", takeaway: "A subscription may cost more.", category: "earnings", tickers: ["NFLX"], sentiment: "positive" },
      { id: "d", headline: "Extra", takeaway: "Unused.", category: "macro", tickers: ["DAL"], sentiment: "neutral" },
    ];
    const quiz = generateDailyQuiz(stories, "2026-12-08");
    expect(quiz).toHaveLength(3);
    expect(generateDailyQuiz(stories, "2026-12-08")).toEqual(quiz);
    expect(scoreQuiz(quiz, quiz.map((q) => q.answerIndex)).correct).toBe(3);
    expect(nextStreak({ streak: 4, lastQuizDate: "2026-12-07" }, "2026-12-08").streak).toBe(5);
    expect(nextStreak({ streak: 4, lastQuizDate: "2026-12-08" }, "2026-12-08").alreadyDone).toBe(true);
    expect(nextStreak({ streak: 4, lastQuizDate: "2026-12-01" }, "2026-12-08").streak).toBe(1);
  });

  it("names Ticq in the short and full brief", () => {
    const scripts = buildBriefScripts({
      dateLabel: "Tuesday, December 8",
      firstName: "Alex",
      stories: [
        { headline: "Oil rises", takeaway: "Fuel may cost more." },
        { headline: "Fed waits", takeaway: "Borrowing costs stay high." },
        { headline: "Prices", takeaway: "A subscription may cost more." },
        { headline: "Fourth", takeaway: "This should stay out of the short version." },
      ],
      portfolioLine: "Your portfolio illustration is mixed.",
    });
    expect(scripts.full).toContain("Ticq 7am Brief");
    expect(scripts.quick).toContain("Ticq 7am Brief");
    expect(scripts.quick).not.toContain("Fourth");
    expect(scripts.full).toContain("Fourth");
    expect(wordCount(scripts.quick)).toBeLessThan(120);
    expect(scripts.full.toLowerCase()).toContain("not investment advice");
    expect(explainMove({ ticker: "DAL", changePct: -0.021, chains: [] }).takeaway).toContain("DAL");
  });
});

describe("providers and glossary", () => {
  it("selects optional providers only when keys exist", () => {
    expect(newsProviderIds({})).toEqual(["rss", "demo"]);
    expect(newsProviderIds({ RSS_ENABLED: "false", FINNHUB_API_KEY: "x" })).toEqual(["finnhub", "demo"]);
    expect(brokerageOptions({ PLAID_CLIENT_ID: "a", PLAID_SECRET: "b" }).find((item) => item.id === "plaid")?.configured).toBe(true);
    expect(brokerageOptions({}).every((item) => item.configured === false)).toBe(true);
  });

  it("parses RSS and Finnhub fixtures and falls back without an LLM key", async () => {
    const items = parseRss(
      `<?xml version="1.0"?><rss><channel><item><title>Fed &amp; patience</title><link>https://example.com/a</link><description><![CDATA[Rates stay put.]]></description><pubDate>Mon, 08 Dec 2026</pubDate></item></channel></rss>`,
    );
    expect(items[0]).toMatchObject({ title: "Fed & patience", description: "Rates stay put." });
    const mapped = mapFinnhubNews([{ headline: "Chip note", url: "https://example.com/c", datetime: 1_700_000_000, related: "NVDA,AMD", source: "Reuters" }]);
    expect(mapped[0].tickers).toEqual(["NVDA", "AMD"]);
    const summary = await summarizeStory({ headline: "CPI cools", summary: "Prices rose more slowly.", category: "rates" }, {});
    expect(summary.source).toBe("fallback");
    expect(summary.meansForYou.toLowerCase()).toContain("loan");
    expect(parseSummaryJson('{"takeaway":"A","detail":"B","meansForYou":"C"}')?.takeaway).toBe("A");
    const fetched = await summarizeStory({ headline: "Hi", summary: "There." }, { LLM_API_KEY: "test" }, (async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: '{"takeaway":"Plain.","detail":"More.","meansForYou":"Gas."}' } }] }), {
        status: 200,
      })) as typeof fetch);
    expect(fetched.source).toBe("llm");
    expect(fetched.takeaway).toBe("Plain.");
    expect(fallbackSummary({ headline: "Only a headline" }).takeaway).toContain("headline");
  });

  it("links jargon to a lesson", () => {
    const parts = splitGlossary("The Fed moved 25 basis points and the yield barely changed.");
    const term = parts.find((part) => part.type === "term");
    expect(term && term.type === "term" ? term.lessonSlug : "").toBe("interest-rates");
  });
});

import { worthWatching } from "./watching";
import { lotTotals, parseLotsCsv, readLotDraft } from "./lots";

describe("worth watching", () => {
  const companies = { XOM: { name: "Exxon" }, CVX: { name: "Chevron" }, DAL: { name: "Delta" }, JPM: { name: "JPMorgan" }, NVDA: { name: "Nvidia" }, TSLA: { name: "Tesla" }, AAPL: { name: "Apple" } };
  it("turns today's themes into educational ideas with tickers, never 'buy'", () => {
    const ideas = worthWatching({
      companies,
      stories: [
        { id: "s1", headline: "Oil falls as supply glut fears grow", live: true, factors: [{ factor: "oil", shock: -0.02 }], direct: [] },
        { id: "s2", headline: "Fed official says cuts can wait", live: true, factors: [{ factor: "rates", shock: 0.02 }], direct: [] },
        { id: "s3", headline: "Nvidia lawyer testifies", live: true, factors: [], direct: [{ ticker: "NVDA" }] },
      ],
    });
    expect(ideas.map((idea) => idea.storyId)).toEqual(["s1", "s2", "s3"]);
    expect(ideas[0].why).toMatch(/airlines like DAL often benefit/);
    expect(ideas[0].tickers[0]).toBe("DAL");
    expect(ideas[1].title).toBe("Rate-cut hopes are fading");
    for (const idea of ideas) expect(`${idea.title} ${idea.why}`).not.toMatch(/\bbuy\b/i);
  });
});

describe("transaction lots", () => {
  const lot = (id: string, side: "buy" | "sell", shares: number, price: number, at: string, fees = 0) => ({ id, side, shares, price, fees, at, createdAt: at });
  it("adds buys at different prices into one holding with an average cost", () => {
    const totals = lotTotals([lot("a", "buy", 5, 180, "2026-03-12"), lot("b", "buy", 3, 210, "2026-08-04")]);
    expect(totals.shares).toBe(8);
    expect(totals.costBasis).toBeCloseTo(1530);
    expect(totals.avgCost).toBeCloseTo(191.25);
    expect(totals.firstDate).toBe("2026-03-12");
  });
  it("realizes gains on sells at the average cost, fees included", () => {
    const totals = lotTotals([lot("a", "buy", 10, 100, "2026-01-02", 10), lot("b", "buy", 10, 120, "2026-02-02"), lot("c", "sell", 5, 150, "2026-03-02", 5)]);
    // avg cost = (1000 + 10 + 1200) / 20 = 110.5; realized = 5*150 - 5 - 5*110.5 = 192.5
    expect(totals.realized).toBeCloseTo(192.5);
    expect(totals.shares).toBe(15);
    expect(totals.avgCost).toBeCloseTo(110.5);
  });
  it("flags a sell larger than the shares held on that date", () => {
    expect(lotTotals([lot("a", "buy", 2, 10, "2026-05-01"), lot("b", "sell", 3, 12, "2026-05-02")]).oversold).toBe("b");
    expect(lotTotals([lot("b", "sell", 1, 12, "2026-04-30"), lot("a", "buy", 2, 10, "2026-05-01")]).oversold).toBe("b");
  });
  it("validates the add-transaction form", () => {
    expect(readLotDraft({ ticker: "amzn", side: "buy", shares: "0.5", price: "210", at: "" }, "2026-12-08")).toMatchObject({ ok: true, draft: { ticker: "AMZN", shares: 0.5, at: "2026-12-08" } });
    expect(readLotDraft({ ticker: "AMZN", shares: "0", price: "1" }, "2026-12-08").ok).toBe(false);
    expect(readLotDraft({ ticker: "AMZN", shares: "1", price: "1", at: "2027-01-01" }, "2026-12-08").ok).toBe(false);
  });
  it("reads both CSV shapes", () => {
    const holdings = parseLotsCsv("ticker,shares,cost_basis,purchase_date\nAAPL,4,190,2024-06-01", "2026-12-08");
    expect(holdings).toMatchObject({ mode: "holdings", rows: [{ ticker: "AAPL", side: "buy", shares: 4, price: 190, at: "2024-06-01" }] });
    const lots = parseLotsCsv("date,ticker,side,shares,price,fees\n2026-03-12,AMZN,buy,5,180,0\n8/4/2026,AMZN,Buy,3,$210,1\n2026-09-01,AMZN,sell,2,230,", "2026-12-08");
    expect(lots.mode).toBe("lots");
    expect(lots.errors).toEqual([]);
    expect(lots.rows.map((row) => [row.side, row.shares, row.price, row.at, row.fees])).toEqual([["buy", 5, 180, "2026-03-12", 0], ["buy", 3, 210, "2026-08-04", 1], ["sell", 2, 230, "2026-09-01", 0]]);
  });
  it("allows a starting position with no date, and a total amount paid instead of a price", () => {
    expect(readLotDraft({ ticker: "AAPL", shares: "4", price: "190", unknownDate: "on" }, "2026-12-08")).toMatchObject({ ok: true, draft: { at: "" } });
    expect(readLotDraft({ ticker: "AAPL", shares: "4", total: "760", costMode: "total", unknownDate: "on" }, "2026-12-08")).toMatchObject({ ok: true, draft: { price: 190, at: "" } });
    expect(readLotDraft({ ticker: "AAPL", shares: "4", price: "1", total: "760", costMode: "price" }, "2026-12-08")).toMatchObject({ ok: true, draft: { price: 1, at: "2026-12-08" } });
  });
  it("keeps a blank CSV date as unknown, and counts undated starting positions first", () => {
    const csv = parseLotsCsv("ticker,shares,cost_basis,purchase_date\nMSFT,2,400,", "2026-12-08");
    expect(csv.errors).toEqual([]);
    expect(csv.rows[0].at).toBe("");
    const totals = lotTotals([lot("later", "buy", 2, 100, "2026-01-05"), lot("start", "buy", 2, 50, ""), lot("sell", "sell", 1, 120, "2026-02-01")]);
    expect(totals.oversold).toBeNull();
    expect(totals.shares).toBe(3);
    expect(totals.avgCost).toBeCloseTo(75);
  });
});

describe("weekly recap from real prices", () => {
  const bars = (closes: number[]) => closes.map((close) => ({ close }));

  it("measures a holding over the last 5 trading days", () => {
    const move = weekMove(bars([50, 100, 102, 104, 103, 105, 110]));
    expect(move.basis).toBe("week");
    expect(move.returnPct).toBeCloseTo(110 / 100 - 1, 10);
  });

  it("falls back to the latest day's quote change when history is short", () => {
    const move = weekMove(bars([100, 101]), { price: 98, prev_close: 100 });
    expect(move.basis).toBe("day");
    expect(move.returnPct).toBeCloseTo(-0.02, 10);
    expect(weekMove(undefined, null).returnPct).toBeNull();
  });

  it("weights a book's weekly move by position value and lists movers", () => {
    const book = bookWeek(
      "real",
      [{ ticker: "AMZN", shares: 2 }, { ticker: "DAL", shares: 10 }],
      0,
      { AMZN: bars([200, 200, 210, 215, 218, 220, 220]), DAL: bars([50, 50, 49, 48, 47, 46, 45]) },
      {},
    );
    expect(book.holdings).toBe(2);
    expect(book.returnPct).toBeCloseTo((2 * 220 + 10 * 45) / (2 * 200 + 10 * 50) - 1, 10);
    const recap = buildWeeklyRecap({ weekLabel: "Dec 20", practice: null, real: book, events: [] });
    expect(recap.sections[0].text).toContain("Largest moves: AMZN +10.0%, DAL -10.0%");
    expect(recap.sections[0].text).toContain("finished the week -1.1%");
  });

  it("says plainly when a book has no holdings instead of 0.0%", () => {
    const recap = buildWeeklyRecap({
      weekLabel: "Dec 20",
      practice: bookWeek("practice", [], 10000, {}, {}),
      real: bookWeek("real", [], 0, {}, {}),
      events: [],
    });
    expect(recap.sections.map((section) => section.text)).toEqual(["No holdings in your practice portfolio yet.", "No real holdings added yet."]);
  });

  it("does not claim 0.0% when prices are unavailable", () => {
    const book = bookWeek("real", [{ ticker: "AMZN", shares: 1 }], 0, {}, {});
    expect(book.returnPct).toBeNull();
    const recap = buildWeeklyRecap({ weekLabel: "Dec 20", practice: null, real: book, events: [] });
    expect(recap.sections[0].text).toContain("isn't available yet");
  });
});
