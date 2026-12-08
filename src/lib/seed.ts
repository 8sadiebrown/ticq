import { COMPANIES, EDGES, EXPOSURE_NOTES, LESSONS } from "./catalog";
import { get, migrate, run } from "./db";
import { hashPassword } from "./passwords";
import { finishLots } from "./lots-store";
import { io } from "next/cache";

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
    await purgeSampleData();
    return;
  }
  try {
    const now = new Date();
    // Modeled factor sensitivities (hand-set per company in the catalog); an assumption, not a measurement.
    const betas = Object.fromEntries(COMPANIES.map((company) => [company.ticker, company.loadings]));
    await run("insert or ignore into meta (key, value) values (?, ?)", ["edges", JSON.stringify(EDGES)]);
    await run("insert or ignore into meta (key, value) values (?, ?)", ["exposure", JSON.stringify(EXPOSURE_NOTES)]);
    await run("insert or replace into meta (key, value) values (?, ?)", ["betas", JSON.stringify(betas)]);
    await run("insert or ignore into meta (key, value) values (?, ?)", ["lessons", JSON.stringify(LESSONS.map((lesson) => lesson.slug))]);
    for (const company of COMPANIES) {
      await run("insert or ignore into documents (kind, id, payload) values (?, ?, ?)", ["company", company.ticker, JSON.stringify(company)]);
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
    await run("insert or ignore into meta (key, value) values (?, ?)", ["asof", now.toISOString()]);
    await finishLots();
    await purgeSampleData();
  } catch (error) {
    console.error(error);
    throw error;
  }
}

/** One-time removal of the sample market data this app used to seed. Real data replaces all of it. */
export async function purgeSampleData(): Promise<void> {
  const done = await get<{ value: string }>("select value from meta where key = 'purged_sample_v1'");
  if (done) return;
  for (const kind of ["market", "sector", "calendar", "earnings", "dividend", "filing", "story", "candles", "benchmark", "beta", "club", "prediction", "recap", "brief"]) {
    await run("delete from documents where kind = ?", [kind]);
  }
  await run("delete from notifications where id in ('n1', 'n2', 'n3')");
  // Prices were sample numbers; real quotes are written as they are fetched.
  await run("delete from quotes");
  const betas = Object.fromEntries(COMPANIES.map((company) => [company.ticker, company.loadings]));
  await run("insert or replace into meta (key, value) values (?, ?)", ["betas", JSON.stringify(betas)]);
  await run("insert or replace into meta (key, value) values (?, ?)", ["purged_sample_v1", new Date().toISOString()]);
}

export async function documentCount(): Promise<number> {
  const row = await get<{ n: number }>("select count(*) as n from documents");
  return Number(row?.n ?? 0);
}
