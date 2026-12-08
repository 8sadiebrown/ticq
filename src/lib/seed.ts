import { COMPANIES, EDGES, EXPOSURE_NOTES, LESSONS, STORIES } from "./catalog";
import { get, migrate, run } from "./db";
import { recoverBetas, type FactorId } from "./engine/impact";
import { buildWeeklyRecap } from "./engine/portfolio";
import { hashPassword } from "./passwords";
import { finishLots } from "./lots-store";
import { io } from "next/cache";
import { localDateKeyInZone, zonedParts } from "./engine/time";

const FACTORS: FactorId[] = ["market", "rates", "oil", "usd", "inflation", "china", "trade"];

let boot: Promise<void> | null = null;

export function bootstrap(): Promise<void> {
  if (!boot) {
    boot = seed().catch((error) => {
      boot = null;
      throw error;
    });
  }
  return boot;
}

function rng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function isoDaysAgo(days: number, now = new Date()): string {
  const date = new Date(now.getTime() - days * 86400000);
  return date.toISOString();
}

async function seed(): Promise<void> {
  await io();
  await migrate();
  // "asof" is the last row seed() writes, so its presence means a complete seed. Checking it (not the
  // users table) lets a half-finished seed resume, and "insert or ignore" lets concurrent serverless
  // instances seed at the same time without tripping over each other's rows.
  const existing = await get<{ n: number }>("select count(*) as n from meta where key = 'asof'");
  if (existing && Number(existing.n) > 0) {
    await run("update users set timezone = ? where id = ? and timezone = ?", ["America/New_York", "user_demo", "Asia/Tokyo"]);
    await finishLots();
    return;
  }
  try {
    const now = new Date();
    const days = 90;
    const factorReturns: Record<string, number[]> = {};
    const random = rng(20261208);
    for (const factor of FACTORS) {
      factorReturns[factor] = Array.from({ length: days }, () => (random() - 0.48) * 0.01);
    }
    const assetReturns: Record<string, number[]> = {};
    const candles: Record<string, { date: string; open: number; high: number; low: number; close: number; volume: number }[]> = {};
    for (const company of COMPANIES) {
      const series: number[] = [];
      for (let i = 0; i < days; i++) {
        let ret = (random() - 0.5) * 0.004;
        for (const factor of FACTORS) ret += (company.loadings[factor] ?? 0) * factorReturns[factor][i];
        series.push(ret);
      }
      assetReturns[company.ticker] = series;
      let level = 100;
      const path = [level];
      for (const ret of series) {
        level *= 1 + ret;
        path.push(level);
      }
      const scale = company.price / path[path.length - 1];
      const closes = path.map((point) => Math.round(point * scale * 100) / 100);
      candles[company.ticker] = closes.slice(1).map((close, index) => {
        const open = closes[index];
        const high = Math.max(open, close) * (1 + random() * 0.006);
        const low = Math.min(open, close) * (1 - random() * 0.006);
        return {
          date: isoDaysAgo(days - index, now).slice(0, 10),
          open: round(open),
          high: round(high),
          low: round(low),
          close,
          volume: Math.round(2_000_000 + random() * 8_000_000),
        };
      });
    }
    const spyReturns = factorReturns.market.map((value) => value * 1 + (random() - 0.5) * 0.001);
    assetReturns.SPY = spyReturns;
    const betas = recoverBetas(assetReturns, factorReturns);
    await run("insert or ignore into meta (key, value) values (?, ?)", ["edges", JSON.stringify(EDGES)]);
    await run("insert or ignore into meta (key, value) values (?, ?)", ["exposure", JSON.stringify(EXPOSURE_NOTES)]);
    await run("insert or ignore into meta (key, value) values (?, ?)", ["betas", JSON.stringify(betas)]);
    await run("insert or ignore into meta (key, value) values (?, ?)", ["lessons", JSON.stringify(LESSONS.map((lesson) => lesson.slug))]);
    await run("insert or ignore into documents (kind, id, payload) values (?, ?, ?)", ["benchmark", "SPY", JSON.stringify(pathFromReturns(spyReturns, 5800))]);

    for (const company of COMPANIES) {
      await run("insert or ignore into documents (kind, id, payload) values (?, ?, ?)", ["company", company.ticker, JSON.stringify(company)]);
      const series = candles[company.ticker];
      const price = series[series.length - 1].close;
      const prev = series[series.length - 2].close;
      const volume = series[series.length - 1].volume;
      const avg = series.slice(-20).reduce((sum, bar) => sum + bar.volume, 0) / 20;
      await run("insert or ignore into quotes (ticker, price, prev_close, volume, avg_volume) values (?, ?, ?, ?, ?)", [
        company.ticker,
        price,
        prev,
        volume,
        avg,
      ]);
      await run("insert or ignore into documents (kind, id, payload) values (?, ?, ?)", ["candles", company.ticker, JSON.stringify(series)]);
      await run("insert or ignore into documents (kind, id, payload) values (?, ?, ?)", [
        "beta",
        company.ticker,
        JSON.stringify(betas[company.ticker] ?? {}),
      ]);
    }

    for (const story of STORIES) {
      const publishedAt = new Date(now.getTime() - story.hoursAgo * 3600000).toISOString();
      await run("insert or ignore into documents (kind, id, payload) values (?, ?, ?)", [
        "story",
        story.id,
        JSON.stringify({ ...story, publishedAt, demo: true }),
      ]);
    }

    const password = hashPassword("demo");
    const zone = "America/New_York";
    await run(
      `insert or ignore into users (
        id, email, name, password_hash, timezone, regions, sectors, experience,
        use_practice, use_real, portfolio_view, alert_move, quiet_start, quiet_end,
        notify_push, notify_email, notify_in_app, onboarding_complete, theme, streak,
        last_quiz_date, badges, lessons_done, target_allocation, created_at
      ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        "user_demo",
        "demo@ticq.app",
        "Alex Rivera",
        password,
        zone,
        JSON.stringify(["United States", "China", "Global"]),
        JSON.stringify(["Technology", "Consumer Discretionary", "Energy", "Financials"]),
        "learning",
        1,
        1,
        "combined",
        0.03,
        22,
        7,
        1,
        0,
        1,
        1,
        "system",
        4,
        isoDaysAgo(1, now).slice(0, 10),
        JSON.stringify(["first-quiz", "streak-3", "first-lesson"]),
        JSON.stringify(["what-is-a-stock", "etfs"]),
        JSON.stringify({ Technology: 0.25, Financials: 0.15, Energy: 0.1, "Consumer Discretionary": 0.2, Industrials: 0.1, "Communication Services": 0.1, Other: 0.1 }),
        now.toISOString(),
      ],
    );

    await run("insert or ignore into portfolios (id, user_id, kind, cash) values (?, ?, ?, ?)", ["pf_practice", "user_demo", "practice", 1624]);
    await run("insert or ignore into portfolios (id, user_id, kind, cash) values (?, ?, ?, ?)", ["pf_real", "user_demo", "real", 0]);
    const practice = [
      ["DAL", 40, 55, 80],
      ["XOM", 22, 108, 70],
      ["NVDA", 8, 130, 60],
      ["JPM", 12, 230, 50],
    ] as const;
    const real = [
      ["AAPL", 6, 198, 200],
      ["NKE", 14, 104, 100],
      ["SBUX", 18, 90, 40],
      ["NFLX", 3, 760, 30],
      ["CMG", 8, 62, 18],
    ] as const;
    for (const [ticker, shares, cost, ago] of practice) {
      await run("insert or ignore into positions (id, portfolio_id, ticker, shares, avg_cost, opened_at) values (?, ?, ?, ?, ?, ?)", [
        `pos_p_${ticker}`,
        "pf_practice",
        ticker,
        shares,
        cost,
        isoDaysAgo(ago, now).slice(0, 10),
      ]);
      await run("insert or ignore into trades (id, portfolio_id, ticker, side, shares, price, at) values (?, ?, ?, ?, ?, ?, ?)", [
        `tr_${ticker}`,
        "pf_practice",
        ticker,
        "buy",
        shares,
        cost,
        isoDaysAgo(ago, now),
      ]);
    }
    for (const [ticker, shares, cost, ago] of real) {
      await run("insert or ignore into positions (id, portfolio_id, ticker, shares, avg_cost, opened_at) values (?, ?, ?, ?, ?, ?)", [
        `pos_r_${ticker}`,
        "pf_real",
        ticker,
        shares,
        cost,
        isoDaysAgo(ago, now).slice(0, 10),
      ]);
    }
    for (const ticker of ["SPOT", "AMD", "KO", "TSLA", "WMT"]) {
      await run("insert or ignore into watchlist (user_id, ticker) values (?, ?)", ["user_demo", ticker]);
    }

    const rules = [
      ["rule_move", "*", "pct_move", 0.03, null],
      ["rule_impact", "*", "news_impact", null, null],
      ["rule_file", "*", "filing", null, "8-K,10-Q,4"],
      ["rule_earn", "*", "earnings", null, null],
      ["rule_nvda", "NVDA", "price_above", 160, null],
    ] as const;
    for (const [id, ticker, kind, threshold, forms] of rules) {
      await run("insert or ignore into alert_rules (id, user_id, ticker, kind, threshold, forms, enabled) values (?, ?, ?, ?, ?, ?, 1)", [
        id,
        "user_demo",
        ticker,
        kind,
        threshold,
        forms,
      ]);
    }
    await run(
      "insert or ignore into notifications (id, user_id, ticker, title, body, read, created_at) values (?, ?, ?, ?, ?, ?, ?)",
      ["n1", "user_demo", "DAL", "Ticq · news may matter for DAL", "Oil producers cut supply. Jet fuel is a major cost, and this practice position is in the path.", 0, isoDaysAgo(0.2, now)],
    );
    await run(
      "insert or ignore into notifications (id, user_id, ticker, title, body, read, created_at) values (?, ?, ?, ?, ?, ?, ?)",
      ["n2", "user_demo", "XOM", "Ticq · XOM moved with oil", "The sample energy story lines up with the Exxon practice holding.", 0, isoDaysAgo(0.3, now)],
    );
    await run(
      "insert or ignore into notifications (id, user_id, ticker, title, body, read, created_at) values (?, ?, ?, ?, ?, ?, ?)",
      ["n3", "user_demo", "AAPL", "Ticq · new SEC filing · AAPL", "A sample 8-K landed for Apple, which is in your real holdings.", 1, isoDaysAgo(1.2, now)],
    );

    const calls = [
      ["p1", "DAL", "negative", -0.021, -0.03, "Fuel costs", 12],
      ["p2", "XOM", "positive", 0.018, 0.01, "Oil up", 12],
      ["p3", "NVDA", "positive", -0.012, 0.02, "Chip demand", 20],
      ["p4", "JPM", "positive", 0.008, 0.004, "Rates", 20],
      ["p5", "AAPL", "negative", -0.01, 0.015, "Dollar", 30],
      ["p6", "NKE", "negative", -0.02, -0.018, "China", 30],
      ["p7", "NFLX", "positive", 0.016, 0.022, "Price increase", 40],
      ["p8", "SBUX", "negative", 0.004, -0.01, "China stores", 40],
      ["p9", "DAL", "mixed", 0.003, 0.02, "Bookings versus fuel", 50],
      ["p10", "CMG", "negative", -0.001, -0.008, "Food costs", 55],
      ["p11", "JPM", "negative", -0.009, -0.004, "Card losses", 60],
      ["p12", "NVDA", "negative", 0.011, 0.03, "Supply", 70],
    ] as const;
    for (const [id, ticker, direction, d1, w1, story, ago] of calls) {
      await run(
        "insert or ignore into documents (kind, id, payload) values (?, ?, ?)",
        ["prediction", id, JSON.stringify({ userId: "user_demo", ticker, direction, return1d: d1, return1w: w1, story, madeOn: isoDaysAgo(ago, now).slice(0, 10) })],
      );
    }

    const localToday = localDateKeyInZone(now, zone);
    const parts = zonedParts(now, zone);
    const briefDate = parts.hour >= 7 ? localToday : shiftDate(localToday, -1);
    for (let i = 0; i < 7; i++) {
      const date = shiftDate(briefDate, -i);
      await run("insert or ignore into documents (kind, id, payload) values (?, ?, ?)", [
        "brief",
        `user_demo:${date}`,
        JSON.stringify({ userId: "user_demo", localDate: date, storyIds: STORIES.map((story) => story.id), demo: true }),
      ]);
    }
    const recap = buildWeeklyRecap({
      weekLabel: "last week",
      practice: { kind: "practice", returnPct: 0.018, movers: [{ ticker: "NVDA", changePct: 0.034 }, { ticker: "DAL", changePct: -0.021 }, { ticker: "XOM", changePct: 0.017 }] },
      real: { kind: "real", returnPct: 0.006, movers: [{ ticker: "NFLX", changePct: 0.028 }, { ticker: "NKE", changePct: -0.019 }, { ticker: "AAPL", changePct: 0.008 }] },
      events: [{ title: "CPI", when: "Wednesday" }, { title: "Jobless claims", when: "Thursday" }],
    });
    await run("insert or ignore into documents (kind, id, payload) values (?, ?, ?)", ["recap", "user_demo:latest", JSON.stringify({ ...recap, demo: true })]);

    await run("insert or ignore into documents (kind, id, payload) values (?, ?, ?)", [
      "club",
      "campus",
      JSON.stringify({
        name: "North Quad Investing Club",
        code: "CAMPUS",
        members: [
          { name: "Priya Shah", returnPct: 0.062 },
          { name: "Riley Chen", returnPct: 0.041 },
          { name: "Jordan Blake", returnPct: 0.011 },
          { name: "Sam Okonkwo", returnPct: -0.024 },
        ],
      }),
    ]);

    const monday = startOfWeek(now);
    const calendar = [
      { id: "cpi", title: "US CPI", category: "Inflation", region: "United States", day: 2, importance: "high", previous: "2.6%", consensus: "2.5%", actual: null, why: "The inflation print is the number the Federal Reserve watches most closely this month." },
      { id: "claims", title: "Initial jobless claims", category: "Labor", region: "United States", day: 3, importance: "medium", previous: "218k", consensus: "220k", actual: "214k", why: "A low claims number says layoffs are still limited." },
      { id: "ecb", title: "ECB speaker", category: "Central bank", region: "Europe", day: 2, importance: "medium", previous: null, consensus: null, actual: null, why: "European rate talk moves the euro and global bond yields." },
      { id: "pmi", title: "Flash manufacturing PMI", category: "Growth", region: "United States", day: 4, importance: "medium", previous: "51.2", consensus: "51.0", actual: null, why: "PMI is a fast survey of whether factories are expanding." },
      { id: "boe", title: "Bank of England minutes", category: "Central bank", region: "United Kingdom", day: 1, importance: "low", previous: null, consensus: null, actual: null, why: "Minutes show how split the committee was." },
    ];
    for (const event of calendar) {
      const when = new Date(monday.getTime() + event.day * 86400000);
      await run("insert or ignore into documents (kind, id, payload) values (?, ?, ?)", [
        "calendar",
        event.id,
        JSON.stringify({ ...event, startsAt: when.toISOString(), demo: true }),
      ]);
    }

    const earnings = [
      { ticker: "NFLX", whenDays: -20, status: "beat", epsActual: "5.42", epsEstimate: "5.10", guidance: "Raised", summary: "Netflix beat profit estimates and kept its outlook. The sample call spent more time on ads than on password sharing." },
      { ticker: "DAL", whenDays: 6, status: "upcoming", epsActual: null, epsEstimate: "1.48", guidance: null, summary: "Delta reports next. Watch fuel costs against the booking commentary already in the brief." },
      { ticker: "JPM", whenDays: 9, status: "upcoming", epsActual: null, epsEstimate: "4.35", guidance: null, summary: "The card-delinquency comment is the preview. The report will put a number on it." },
      { ticker: "AAPL", whenDays: 24, status: "upcoming", epsActual: null, epsEstimate: "2.15", guidance: null, summary: "Apple's report is a China and services story as much as an iPhone story." },
      { ticker: "NVDA", whenDays: 18, status: "upcoming", epsActual: null, epsEstimate: "0.92", guidance: null, summary: "Packaging constraints are the supply question. Demand commentary is the other half." },
      { ticker: "SBUX", whenDays: -40, status: "miss", epsActual: "0.78", epsEstimate: "0.84", guidance: "Lowered", summary: "Starbucks missed and pointed to softer China traffic. US stores were steadier in the sample." },
    ];
    for (const row of earnings) {
      await run("insert or ignore into documents (kind, id, payload) values (?, ?, ?)", [
        "earnings",
        `${row.ticker}:${row.whenDays}`,
        JSON.stringify({ ...row, when: isoDaysAgo(-row.whenDays, now).slice(0, 10), demo: true }),
      ]);
    }

    const dividends = [
      { ticker: "AAPL", cash: 0.26, exDays: 12, payDays: 20 },
      { ticker: "XOM", cash: 0.99, exDays: 9, payDays: 18 },
      { ticker: "JPM", cash: 1.3, exDays: 16, payDays: 28 },
      { ticker: "SBUX", cash: 0.6, exDays: 21, payDays: 35 },
      { ticker: "NKE", cash: 0.37, exDays: -5, payDays: 4 },
    ];
    for (const row of dividends) {
      await run("insert or ignore into documents (kind, id, payload) values (?, ?, ?)", [
        "dividend",
        `${row.ticker}:${row.exDays}`,
        JSON.stringify({
          ticker: row.ticker,
          cashPerShare: row.cash,
          exDate: isoDaysAgo(-row.exDays, now).slice(0, 10),
          payDate: isoDaysAgo(-row.payDays, now).slice(0, 10),
          demo: true,
        }),
      ]);
    }

    const filings = [
      { ticker: "AAPL", form: "8-K", title: "Item 2.02 results furnished", days: 2, summary: "A sample current report pointing at the earnings release." },
      { ticker: "JPM", form: "8-K", title: "Card portfolio update", days: 1, summary: "Management furnished the delinquency comment that is also in the brief." },
      { ticker: "NVDA", form: "4", title: "Form 4 insider sale", days: 4, summary: "A sample insider sale, small relative to the share count. Not a thesis by itself." },
      { ticker: "NKE", form: "10-Q", title: "Quarterly report", days: 15, summary: "The quarterly filing breaks out Greater China revenue." },
      { ticker: "DAL", form: "8-K", title: "Traffic release", days: 3, summary: "A sample traffic update: loads firm, fuel called out as the swing factor." },
    ];
    for (const row of filings) {
      await run("insert or ignore into documents (kind, id, payload) values (?, ?, ?)", [
        "filing",
        `${row.ticker}:${row.form}:${row.days}`,
        JSON.stringify({ ...row, filedAt: isoDaysAgo(row.days, now), url: `https://www.sec.gov/edgar/search/#/q=${row.ticker}`, demo: true }),
      ]);
    }

    const markets = [
      ["SPX", "S&P 500", "Indexes", 6124, 0.004],
      ["NDX", "Nasdaq 100", "Indexes", 21440, 0.007],
      ["DJI", "Dow", "Indexes", 44820, 0.002],
      ["RUT", "Russell 2000", "Indexes", 2288, -0.003],
      ["FTSE", "FTSE 100", "Indexes", 8320, 0.001],
      ["DAX", "DAX", "Indexes", 20410, 0.003],
      ["NIKKEI", "Nikkei 225", "Indexes", 39850, -0.004],
      ["HSI", "Hang Seng", "Indexes", 19840, -0.008],
      ["ES", "S&P futures", "Futures", 6142, 0.003],
      ["NQ", "Nasdaq futures", "Futures", 21510, 0.006],
      ["US2Y", "US 2-year", "Yields", 3.92, 0.04],
      ["US10Y", "US 10-year", "Yields", 4.18, 0.03],
      ["US30Y", "US 30-year", "Yields", 4.41, 0.02],
      ["EURUSD", "EUR / USD", "FX", 1.082, -0.004],
      ["USDJPY", "USD / JPY", "FX", 151.4, 0.005],
      ["GBPUSD", "GBP / USD", "FX", 1.294, -0.002],
      ["DXY", "Dollar index", "FX", 104.6, 0.004],
      ["WTI", "WTI crude", "Commodities", 78.4, 0.021],
      ["BRENT", "Brent", "Commodities", 82.1, 0.019],
      ["GOLD", "Gold", "Commodities", 2684, -0.004],
      ["BTC", "Bitcoin", "Crypto", 97420, 0.012],
    ] as const;
    for (const [symbol, name, group, price, changePct] of markets) {
      await run("insert or ignore into documents (kind, id, payload) values (?, ?, ?)", [
        "market",
        symbol,
        JSON.stringify({ symbol, name, group, price, changePct, demo: true }),
      ]);
    }
    const sectorMoves: [string, number][] = [
      ["Technology", 0.008],
      ["Communication Services", 0.006],
      ["Financials", 0.004],
      ["Energy", 0.018],
      ["Industrials", -0.004],
      ["Consumer Discretionary", -0.006],
      ["Consumer Staples", 0.002],
      ["Health Care", 0.001],
      ["Utilities", -0.003],
      ["Real Estate", -0.007],
      ["Materials", 0.003],
    ];
    for (const [name, changePct] of sectorMoves) {
      await run("insert or ignore into documents (kind, id, payload) values (?, ?, ?)", ["sector", name, JSON.stringify({ name, changePct, demo: true })]);
    }
    await run("insert or ignore into meta (key, value) values (?, ?)", ["asof", now.toISOString()]);
    await finishLots();
  } catch (error) {
    console.error(error);
    throw error;
  }
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function pathFromReturns(returns: number[], end: number): number[] {
  let level = 100;
  const path = [level];
  for (const ret of returns) {
    level *= 1 + ret;
    path.push(level);
  }
  const scale = end / path[path.length - 1];
  return path.map((point) => round(point * scale));
}

function shiftDate(key: string, days: number): string {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function startOfWeek(now: Date): Date {
  const day = now.getUTCDay();
  const delta = day === 0 ? -6 : 1 - day;
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + delta));
}

export async function documentCount(): Promise<number> {
  const row = await get<{ n: number }>("select count(*) as n from documents");
  return Number(row?.n ?? 0);
}
