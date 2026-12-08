"use server";

import { normalizeTheme } from "./theme";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { all, get, run } from "./db";
import { cookieOptions, SESSION_COOKIE, signSession } from "./session";
import { hashPassword, verifyPassword } from "./passwords";
import { applyTrade, parseHoldingsCsv, upsertHolding } from "./engine/portfolio";
import { badgesFor, generateDailyQuiz, nextStreak, scoreQuiz } from "./engine/market";
import { bootstrap } from "./seed";
import { resolveTimeZone } from "./engine/time";
import { currentUser } from "./auth";
import type { BookState } from "./engine/types";
import type { QuizStory } from "./engine/market";

async function refresh() {
  revalidatePath("/", "layout");
}

export async function login(formData: FormData) {
  await bootstrap();
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");
  const user = await get<{ id: string; password_hash: string; onboarding_complete: number }>(
    "select id, password_hash, onboarding_complete from users where email = ?",
    [email],
  );
  if (!user || !verifyPassword(password, user.password_hash)) redirect("/login?error=1");
  (await cookies()).set(SESSION_COOKIE, await signSession(user.id), cookieOptions());
  redirect(user.onboarding_complete ? "/brief" : "/onboarding");
}

export async function demoLogin() {
  await bootstrap();
  (await cookies()).set(SESSION_COOKIE, await signSession("user_demo"), cookieOptions());
  redirect("/brief");
}

export async function signup(formData: FormData) {
  await bootstrap();
  const name = String(formData.get("name") || "").trim() || "New reader";
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");
  if (!email.includes("@") || password.length < 4) redirect("/signup?error=1");
  const existing = await get("select id from users where email = ?", [email]);
  if (existing) redirect("/signup?error=taken");
  const id = randomUUID();
  await run(
    `insert into users (
      id, email, name, password_hash, timezone, regions, sectors, experience,
      use_practice, use_real, portfolio_view, alert_move, quiet_start, quiet_end,
      notify_push, notify_email, notify_in_app, onboarding_complete, theme, streak,
      last_quiz_date, badges, lessons_done, target_allocation, created_at
    ) values (?, ?, ?, ?, ?, '[]', '[]', 'new', 0, 0, 'combined', 0.03, 22, 7, 1, 0, 1, 0, 'system', 0, null, '[]', '[]', '{}', ?)`,
    [id, email, name, hashPassword(password), "America/New_York", new Date().toISOString()],
  );
  (await cookies()).set(SESSION_COOKIE, await signSession(id), cookieOptions());
  redirect("/onboarding");
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/");
}


const DEFAULT_RULES: [string, string, number | null, string | null][] = [
  ["pct_move", "*", null, null],
  ["news_impact", "*", null, null],
  ["filing", "*", null, "8-K,10-Q,4"],
  ["earnings", "*", null, null],
];

/** New accounts used to start with no alert rules, so no alert could ever fire. */
async function ensureDefaultRules(userId: string, moveThreshold: number) {
  const existing = await get("select id from alert_rules where user_id = ? limit 1", [userId]);
  if (existing) return;
  for (const [kind, ticker, threshold, forms] of DEFAULT_RULES) {
    await run("insert or ignore into alert_rules (id, user_id, ticker, kind, threshold, forms, enabled) values (?, ?, ?, ?, ?, ?, 1)", [
      `${userId}:${kind}:${ticker}`,
      userId,
      ticker,
      kind,
      kind === "pct_move" ? moveThreshold : threshold,
      forms,
    ]);
  }
}

export async function setRuleEnabled(ruleId: string, enabled: boolean) {
  const user = await currentUser();
  if (!user) redirect("/login");
  await run("update alert_rules set enabled = ? where id = ? and user_id = ?", [enabled ? 1 : 0, ruleId, user.id]);
  await refresh();
}

export async function completeOnboarding(input: {
  timezone: string;
  experience: string;
  regions: string[];
  sectors: string[];
  practice: boolean;
  real: boolean;
  tickers: string[];
}) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const practice = input.practice || (!input.practice && !input.real);
  const real = input.real;
  await run(
    "update users set timezone = ?, experience = ?, regions = ?, sectors = ?, use_practice = ?, use_real = ?, portfolio_view = ?, onboarding_complete = 1 where id = ?",
    [
      resolveTimeZone(input.timezone),
      input.experience || "new",
      JSON.stringify(input.regions),
      JSON.stringify(input.sectors),
      practice ? 1 : 0,
      real ? 1 : 0,
      practice && real ? "combined" : practice ? "practice" : "real",
      user.id,
    ],
  );
  if (practice) {
    const row = await get("select id from portfolios where user_id = ? and kind = 'practice'", [user.id]);
    if (!row) await run("insert into portfolios (id, user_id, kind, cash) values (?, ?, 'practice', 10000)", [randomUUID(), user.id]);
  }
  if (real) {
    const row = await get("select id from portfolios where user_id = ? and kind = 'real'", [user.id]);
    if (!row) await run("insert into portfolios (id, user_id, kind, cash) values (?, ?, 'real', 0)", [randomUUID(), user.id]);
  }
  for (const ticker of input.tickers) {
    await run("insert into watchlist (user_id, ticker) values (?, ?) on conflict(user_id, ticker) do nothing", [user.id, ticker.toUpperCase()]);
  }
  await ensureDefaultRules(user.id, user.alert_move);
  await refresh();
  redirect("/brief");
}

/** Reads a number from a form, falling back when it is blank or not a number and keeping it in range. */
function clampNumber(value: FormDataEntryValue | null, min: number, max: number, fallback: number): number {
  const parsed = value === null || value === "" ? Number.NaN : Number(value);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

export async function saveSettings(formData: FormData) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const practice = formData.get("practice") === "on";
  const real = formData.get("real") === "on";
  const move = clampNumber(formData.get("alert_move"), 0.5, 20, 3) / 100;
  await run(
    `update users set timezone = ?, experience = ?, theme = ?, alert_move = ?, quiet_start = ?, quiet_end = ?,
     notify_push = ?, notify_email = ?, notify_in_app = ?, use_practice = ?, use_real = ?, portfolio_view = ?,
     regions = ?, sectors = ? where id = ?`,
    [
      resolveTimeZone(String(formData.get("timezone") || ""), resolveTimeZone(user.timezone)),
      String(formData.get("experience") || user.experience),
      normalizeTheme(String(formData.get("theme") || user.theme)),
      move,
      Math.round(clampNumber(formData.get("quiet_start"), 0, 23, 22)),
      Math.round(clampNumber(formData.get("quiet_end"), 0, 23, 7)),
      formData.get("notify_push") === "on" ? 1 : 0,
      formData.get("notify_email") === "on" ? 1 : 0,
      formData.get("notify_in_app") === "on" ? 1 : 0,
      practice ? 1 : 0,
      real ? 1 : 0,
      String(formData.get("view") || "combined"),
      JSON.stringify(String(formData.get("regions") || "").split(",").map((item) => item.trim()).filter(Boolean)),
      JSON.stringify(String(formData.get("sectors") || "").split(",").map((item) => item.trim()).filter(Boolean)),
      user.id,
    ],
  );
  await ensureDefaultRules(user.id, move);
  await run("update alert_rules set threshold = ? where user_id = ? and kind = 'pct_move' and ticker = '*'", [move, user.id]);
  if (practice && !(await get("select id from portfolios where user_id = ? and kind = 'practice'", [user.id]))) {
    await run("insert into portfolios (id, user_id, kind, cash) values (?, ?, 'practice', 10000)", [randomUUID(), user.id]);
  }
  if (real && !(await get("select id from portfolios where user_id = ? and kind = 'real'", [user.id]))) {
    await run("insert into portfolios (id, user_id, kind, cash) values (?, ?, 'real', 0)", [randomUUID(), user.id]);
  }
  await refresh();
}

export async function setView(view: string) {
  const user = await currentUser();
  if (!user) return;
  if (view !== "practice" && view !== "real" && view !== "combined") return;
  await run("update users set portfolio_view = ? where id = ?", [view, user.id]);
  await refresh();
}

export async function trade(formData: FormData) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const portfolio = await get<{ id: string; cash: number }>("select id, cash from portfolios where user_id = ? and kind = 'practice'", [user.id]);
  if (!portfolio) redirect("/portfolio?book=practice&error=nobook");
  const positions = await all<{ ticker: string; shares: number; avg_cost: number; opened_at: string | null }>(
    "select ticker, shares, avg_cost, opened_at from positions where portfolio_id = ?",
    [portfolio.id],
  );
  const book: BookState = {
    kind: "practice",
    cash: Number(portfolio.cash),
    positions: positions.map((position) => ({
      ticker: position.ticker,
      shares: Number(position.shares),
      avgCost: Number(position.avg_cost),
      book: "practice" as const,
      openedAt: position.opened_at ?? undefined,
    })),
  };
  const result = applyTrade(book, {
    side: String(formData.get("side")) === "sell" ? "sell" : "buy",
    ticker: String(formData.get("ticker") || ""),
    shares: Number(formData.get("shares")),
    price: Number(formData.get("price")),
    at: new Date().toISOString(),
  });
  if (!result.ok) redirect(`/portfolio?book=practice&error=${encodeURIComponent(result.error)}`);
  await run("update portfolios set cash = ? where id = ?", [result.book.cash, portfolio.id]);
  await run("delete from positions where portfolio_id = ?", [portfolio.id]);
  for (const position of result.book.positions) {
    await run("insert into positions (id, portfolio_id, ticker, shares, avg_cost, opened_at) values (?, ?, ?, ?, ?, ?)", [
      randomUUID(),
      portfolio.id,
      position.ticker,
      position.shares,
      position.avgCost,
      position.openedAt ?? new Date().toISOString().slice(0, 10),
    ]);
  }
  await run("insert into trades (id, portfolio_id, ticker, side, shares, price, at) values (?, ?, ?, ?, ?, ?, ?)", [
    randomUUID(),
    portfolio.id,
    String(formData.get("ticker") || "").toUpperCase(),
    String(formData.get("side")),
    Number(formData.get("shares")),
    Number(formData.get("price")),
    new Date().toISOString(),
  ]);
  await refresh();
  redirect("/portfolio?book=practice");
}

export async function importHoldings(formData: FormData) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const parsed = parseHoldingsCsv(String(formData.get("csv") || ""));
  if (parsed.rows.length === 0) redirect("/portfolio?book=real&error=csv");
  let portfolio = await get<{ id: string; cash: number }>("select id, cash from portfolios where user_id = ? and kind = 'real'", [user.id]);
  if (!portfolio) {
    const id = randomUUID();
    await run("insert into portfolios (id, user_id, kind, cash) values (?, ?, 'real', 0)", [id, user.id]);
    portfolio = { id, cash: 0 };
    await run("update users set use_real = 1 where id = ?", [user.id]);
  }
  let book: BookState = { kind: "real", cash: Number(portfolio.cash), positions: [] };
  const existing = await all<{ ticker: string; shares: number; avg_cost: number; opened_at: string | null }>(
    "select ticker, shares, avg_cost, opened_at from positions where portfolio_id = ?",
    [portfolio.id],
  );
  book.positions = existing.map((position) => ({
    ticker: position.ticker,
    shares: Number(position.shares),
    avgCost: Number(position.avg_cost),
    book: "real",
    openedAt: position.opened_at ?? undefined,
  }));
  for (const row of parsed.rows) {
    book = upsertHolding(book, { ticker: row.ticker, shares: row.shares, avgCost: row.costBasis, openedAt: row.purchaseDate || undefined });
  }
  await run("delete from positions where portfolio_id = ?", [portfolio.id]);
  for (const position of book.positions) {
    await run("insert into positions (id, portfolio_id, ticker, shares, avg_cost, opened_at) values (?, ?, ?, ?, ?, ?)", [
      randomUUID(),
      portfolio.id,
      position.ticker,
      position.shares,
      position.avgCost,
      position.openedAt ?? null,
    ]);
  }
  await refresh();
  redirect("/portfolio?book=real");
}

export async function toggleWatch(formData: FormData) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const ticker = String(formData.get("ticker") || "").trim().toUpperCase();
  if (!ticker) return;
  const existing = await get("select ticker from watchlist where user_id = ? and ticker = ?", [user.id, ticker]);
  if (existing) await run("delete from watchlist where user_id = ? and ticker = ?", [user.id, ticker]);
  else await run("insert into watchlist (user_id, ticker) values (?, ?)", [user.id, ticker]);
  await refresh();
}

/** Adds a name Ticq has data for. Anything else comes back with a plain message instead of an empty card. */
export async function addWatch(formData: FormData) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const ticker = String(formData.get("ticker") || "").trim().toUpperCase();
  if (!ticker) redirect("/watchlist?error=empty");
  const known = await get("select ticker from quotes where ticker = ?", [ticker]);
  if (!known) redirect(`/watchlist?error=unknown&t=${encodeURIComponent(ticker.slice(0, 12))}`);
  await run("insert into watchlist (user_id, ticker) values (?, ?) on conflict(user_id, ticker) do nothing", [user.id, ticker]);
  await refresh();
  redirect("/watchlist");
}

export async function removeWatch(formData: FormData) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const ticker = String(formData.get("ticker") || "").trim().toUpperCase();
  if (!ticker) return;
  await run("delete from watchlist where user_id = ? and ticker = ?", [user.id, ticker]);
  await refresh();
}

export async function submitQuiz(formData: FormData) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const raw = JSON.parse(String(formData.get("questions") || "[]")) as QuizStory[];
  const questions = generateDailyQuiz(raw, String(formData.get("date")));
  const answers = questions.map((_, index) => Number(formData.get(`q${index}`)));
  const scored = scoreQuiz(questions, answers);
  const today = String(formData.get("date"));
  const streak = nextStreak({ streak: user.streak, lastQuizDate: user.last_quiz_date }, today);
  const lessons = JSON.parse(user.lessons_done || "[]") as string[];
  const badges = badgesFor({
    quizzes: streak.alreadyDone ? user.streak : user.streak + 1,
    streak: streak.streak,
    perfect: scored.correct === scored.total && scored.total > 0,
    lessons: lessons.length,
  });
  if (!streak.alreadyDone) {
    await run("update users set streak = ?, last_quiz_date = ?, badges = ? where id = ?", [
      streak.streak,
      today,
      JSON.stringify(badges),
      user.id,
    ]);
  }
  await refresh();
  redirect(`/quiz?score=${scored.correct}&total=${scored.total}`);
}

export async function completeLesson(slug: string) {
  const user = await currentUser();
  if (!user) return;
  const done = new Set<string>(JSON.parse(user.lessons_done || "[]"));
  done.add(slug);
  const badges = badgesFor({
    quizzes: user.last_quiz_date ? 1 : 0,
    streak: user.streak,
    perfect: false,
    lessons: done.size,
  });
  await run("update users set lessons_done = ?, badges = ? where id = ?", [JSON.stringify([...done]), JSON.stringify(badges), user.id]);
  await refresh();
}

export async function markAlertsRead() {
  const user = await currentUser();
  if (!user) return;
  await run("update notifications set read = 1 where user_id = ?", [user.id]);
  await refresh();
}
