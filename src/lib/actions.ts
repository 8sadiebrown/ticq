"use server";

import { normalizeTheme } from "./theme";
import { randomInt, randomUUID } from "node:crypto";
import { cleanClubName, makeCode, normalizeCode } from "./engine/clubs";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { all, get, run } from "./db";
import { cookieOptions, SESSION_COOKIE, signSession } from "./session";
import { hashPassword, verifyPassword } from "./passwords";
import { parseLotsCsv, readLotDraft } from "./engine/lots";
import { findUserLot, recomputePosition, writeLot } from "./lots-store";
import { refreshFeeds, setSubscriptions } from "./premium";
import { badgesFor, generateDailyQuiz, nextStreak, scoreQuiz } from "./engine/market";
import { bootstrap } from "./seed";
import { localDateKeyInZone, resolveTimeZone } from "./engine/time";
import { currentUser } from "./auth";
import { deleteUserAccount, DEMO_USER_ID } from "./account";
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

/** Settings > Delete account. Requires typing DELETE. The shared demo account can never be deleted. */
export async function deleteAccount(formData: FormData) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.id === DEMO_USER_ID) redirect("/settings?delete=demo#delete-account");
  if (String(formData.get("confirm") || "").trim() !== "DELETE") redirect("/settings?delete=confirm#delete-account");
  const deleted = await deleteUserAccount(user.id);
  if (!deleted) redirect("/settings?delete=demo#delete-account");
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login?deleted=1");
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
  subscriptions?: string[];
}) {
  const user = await currentUser();
  if (!user) redirect("/login");
  // Practice starts only when chosen; without a portfolio the brief leads with market essentials instead.
  const practice = input.practice;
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
      practice && real ? "combined" : practice ? "practice" : real ? "real" : "combined",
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
  if (input.subscriptions?.length) {
    await setSubscriptions(user.id, input.subscriptions);
    await refreshFeeds(input.subscriptions, { deadlineMs: 8_000 }).catch(() => undefined);
  }
  await refresh();
  redirect("/brief");
}

/** Reads a number from a form, falling back when it is blank or not a number and keeping it in range. */
function clampNumber(value: FormDataEntryValue | null, min: number, max: number, fallback: number): number {
  const parsed = value === null || value === "" ? Number.NaN : Number(value);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

/** Checkbox chips send one value each; older comma-separated text fields still work. */
function listField(formData: FormData, name: string): string[] {
  return [...new Set(formData.getAll(name).flatMap((value) => String(value).split(",")).map((item) => item.trim()).filter(Boolean))].slice(0, 40);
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
      JSON.stringify(listField(formData, "regions")),
      JSON.stringify(listField(formData, "sectors")),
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

function todayIn(zone: string): string {
  return localDateKeyInZone(new Date(), resolveTimeZone(zone));
}

async function bookFor(userId: string, kind: "practice" | "real") {
  return get<{ id: string; cash: number }>("select id, cash from portfolios where user_id = ? and kind = ?", [userId, kind]);
}

/** Back to the portfolio, keeping the reader's saved view unless it would hide the book just changed. */
function portfolioUrl(kind: string, extra = "", view?: string) {
  const keep = view === "combined" || view === kind;
  return `/portfolio?${keep ? "v=1" : `book=${kind}`}${extra}`;
}

/** Starts the $10,000 practice portfolio (or turns an existing one back on). */
export async function startPractice() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (!(await bookFor(user.id, "practice"))) {
    await run("insert into portfolios (id, user_id, kind, cash) values (?, ?, 'practice', 10000)", [randomUUID(), user.id]);
  }
  const view = user.use_real ? "combined" : "practice";
  await run("update users set use_practice = 1, portfolio_view = ? where id = ?", [view, user.id]);
  await refresh();
  redirect(portfolioUrl("practice"));
}

/** Adds one buy or sell to the real or practice book. */
export async function addLot(formData: FormData) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const kind = String(formData.get("book")) === "practice" ? "practice" : "real";
  const read = readLotDraft(Object.fromEntries(formData.entries()), todayIn(user.timezone));
  if (!read.ok) redirect(portfolioUrl(kind, `&error=${encodeURIComponent(read.error)}#add`, user.portfolio_view));
  let book = await bookFor(user.id, kind);
  if (!book) {
    if (kind === "practice") redirect(portfolioUrl(kind, `&error=${encodeURIComponent("Start the practice portfolio first.")}`, user.portfolio_view));
    const id = randomUUID();
    await run("insert into portfolios (id, user_id, kind, cash) values (?, ?, 'real', 0)", [id, user.id]);
    book = { id, cash: 0 };
  }
  if (kind === "real" && !user.use_real) await run("update users set use_real = 1, portfolio_view = ? where id = ?", [user.use_practice ? "combined" : "real", user.id]);
  const result = await writeLot({ portfolioId: book.id, kind, cash: Number(book.cash), before: null, after: read.draft });
  if (!result.ok) redirect(portfolioUrl(kind, `&error=${encodeURIComponent(result.error)}#add`, user.portfolio_view));
  await refresh();
  redirect(portfolioUrl(kind, `&open=${read.draft.ticker}`, user.portfolio_view));
}

export async function updateLot(formData: FormData) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const found = await findUserLot(user.id, String(formData.get("id") || ""));
  if (!found) redirect("/portfolio");
  const read = readLotDraft({ ...Object.fromEntries(formData.entries()), ticker: found.lot.ticker }, todayIn(user.timezone));
  if (!read.ok) redirect(portfolioUrl(found.kind, `&open=${found.lot.ticker}&error=${encodeURIComponent(read.error)}`, user.portfolio_view));
  const result = await writeLot({ portfolioId: found.portfolioId, kind: found.kind, cash: found.cash, before: found.lot, after: read.draft });
  if (!result.ok) redirect(portfolioUrl(found.kind, `&open=${found.lot.ticker}&error=${encodeURIComponent(result.error)}`, user.portfolio_view));
  await refresh();
  redirect(portfolioUrl(found.kind, `&open=${found.lot.ticker}`, user.portfolio_view));
}

export async function deleteLot(formData: FormData) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const found = await findUserLot(user.id, String(formData.get("id") || ""));
  if (!found) redirect("/portfolio");
  const result = await writeLot({ portfolioId: found.portfolioId, kind: found.kind, cash: found.cash, before: found.lot, after: null });
  if (!result.ok) redirect(portfolioUrl(found.kind, `&open=${found.lot.ticker}&error=${encodeURIComponent(result.error)}`, user.portfolio_view));
  await refresh();
  redirect(portfolioUrl(found.kind, `&open=${found.lot.ticker}`, user.portfolio_view));
}

/** Practice buy/sell at today's price: logged as a transaction like any other. */
export async function trade(formData: FormData) {
  formData.set("book", "practice");
  if (!formData.get("at")) formData.set("at", "");
  return addLot(formData);
}

/**
 * CSV import into the real book. Holdings format (ticker, shares, cost_basis, purchase_date) sets each listed
 * ticker to one starting buy, replacing that ticker's transactions; transactions format (date, ticker, side,
 * shares, price, fees) adds each row as a transaction, skipping exact duplicates.
 */
export async function importHoldings(formData: FormData) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const parsed = parseLotsCsv(String(formData.get("csv") || ""), todayIn(user.timezone));
  if (parsed.rows.length === 0) redirect(portfolioUrl("real", `&error=${encodeURIComponent(parsed.errors[0] ?? "Nothing in that CSV could be read.")}#import`));
  let book = await bookFor(user.id, "real");
  if (!book) {
    const id = randomUUID();
    await run("insert into portfolios (id, user_id, kind, cash) values (?, ?, 'real', 0)", [id, user.id]);
    book = { id, cash: 0 };
  }
  if (!user.use_real) await run("update users set use_real = 1, portfolio_view = ? where id = ?", [user.use_practice ? "combined" : "real", user.id]);
  const touched = new Set<string>();
  const skipped: string[] = [];
  if (parsed.mode === "holdings") {
    for (const row of parsed.rows) {
      await run("delete from lots where portfolio_id = ? and ticker = ?", [book.id, row.ticker]);
      await run("insert into lots (id, portfolio_id, ticker, side, shares, price, fees, note, at, created_at) values (?, ?, ?, 'buy', ?, ?, 0, ?, ?, ?)", [
        randomUUID(), book.id, row.ticker, row.shares, row.price, "Imported from CSV", row.at, new Date().toISOString(),
      ]);
      touched.add(row.ticker);
    }
  } else {
    for (const row of parsed.rows) {
      const dup = await get(
        "select id from lots where portfolio_id = ? and ticker = ? and side = ? and at = ? and abs(shares - ?) < 1e-9 and abs(price - ?) < 1e-9",
        [book.id, row.ticker, row.side, row.at, row.shares, row.price],
      );
      if (dup) continue;
      const result = await writeLot({ portfolioId: book.id, kind: "real", cash: 0, before: null, after: row });
      if (!result.ok) skipped.push(row.ticker);
    }
  }
  for (const ticker of touched) await recomputePosition(book.id, ticker);
  await refresh();
  const errors = [...parsed.errors, ...(skipped.length ? [`Skipped a sell larger than the shares held: ${[...new Set(skipped)].join(", ")}.`] : [])];
  redirect(portfolioUrl("real", errors.length ? `&error=${encodeURIComponent(`Imported ${parsed.rows.length - skipped.length} rows. ${errors.slice(0, 2).join(" ")}`)}` : ""));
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

/** "My subscriptions": which paywalled publishers this reader pays for. No passwords, ever. */
export async function saveSubscriptions(formData: FormData) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const ids = formData.getAll("source").map(String);
  await setSubscriptions(user.id, ids);
  if (ids.length) await refreshFeeds(ids, { deadlineMs: 8_000 }).catch(() => undefined);
  await refresh();
  redirect("/settings?saved=subs#subscriptions");
}

/**
 * Watch any listed US company from the research page. The ticker must be in SEC's ticker list or already have
 * a quote row, so a typo can't land on the watchlist.
 */
export async function watchFromResearch(formData: FormData) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const ticker = String(formData.get("ticker") || "").trim().toUpperCase().replace(/[^A-Z0-9.\-]/g, "").slice(0, 10);
  if (!ticker) redirect("/research");
  const known = await get("select ticker from quotes where ticker = ?", [ticker]);
  const { lookupTicker } = await import("./sec");
  if (!known && !(await lookupTicker(ticker).catch(() => null))) redirect(`/research/${encodeURIComponent(ticker)}?error=unknown`);
  const remove = String(formData.get("remove") || "") === "1";
  if (remove) await run("delete from watchlist where user_id = ? and ticker = ?", [user.id, ticker]);
  else await run("insert into watchlist (user_id, ticker) values (?, ?) on conflict(user_id, ticker) do nothing", [user.id, ticker]);
  await refresh();
  redirect(`/research/${encodeURIComponent(ticker)}${remove ? "" : "?watched=1"}`);
}


/**
 * Investing clubs. A club ranks members by the return of their practice portfolio since they joined; real holdings
 * never count. Members are shown by display name only.
 */
async function clubGate(): Promise<{ id: string; equity: number } | string> {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.id === "user_demo") return "Create your own account to start or join a club. The demo account is shared.";
  const { loadWorld } = await import("./world");
  const world = await loadWorld(user);
  if (!world.hasPracticeBook) return "Start a practice portfolio first. Clubs rank practice portfolios.";
  const practiceTickers = await all<{ ticker: string }>(
    "select pos.ticker from positions pos join portfolios p on p.id = pos.portfolio_id where p.user_id = ? and p.kind = 'practice' and pos.shares > 0",
    [user.id],
  );
  if (practiceTickers.some((row) => !world.quotes[row.ticker])) return "Prices are still loading. Try again in a minute.";
  const existing = await get("select 1 as x from club_members where user_id = ?", [user.id]);
  if (existing) return "You are already in a club. Leave it first to join another.";
  return { id: user.id, equity: world.practiceEquity };
}

function clubUrl(error?: string) {
  return `/portfolio?${error ? `clubError=${encodeURIComponent(error)}` : ""}#club`;
}

export async function createClub(formData: FormData) {
  const name = cleanClubName(String(formData.get("name") || ""));
  if (name.length < 3) redirect(clubUrl("Give your club a name of at least 3 characters."));
  const gate = await clubGate();
  if (typeof gate === "string") redirect(clubUrl(gate));
  let code = "";
  for (let attempt = 0; attempt < 8 && !code; attempt += 1) {
    const candidate = makeCode((max) => randomInt(max));
    if (!(await get("select 1 as x from clubs where code = ?", [candidate]))) code = candidate;
  }
  if (!code) redirect(clubUrl("Could not make a join code. Try again."));
  const id = randomUUID();
  const now = new Date().toISOString();
  await run("insert into clubs (id, name, code, owner_id, created_at) values (?, ?, ?, ?, ?)", [id, name, code, gate.id, now]);
  await run("insert into club_members (user_id, club_id, joined_at, start_equity) values (?, ?, ?, ?)", [gate.id, id, now, gate.equity]);
  await refresh();
  redirect(clubUrl());
}

export async function joinClub(formData: FormData) {
  const code = normalizeCode(String(formData.get("code") || ""));
  if (!code) redirect(clubUrl("Enter a join code."));
  const club = await get<{ id: string }>("select id from clubs where code = ?", [code]);
  if (!club) redirect(clubUrl("No club has that join code. Check it and try again."));
  const gate = await clubGate();
  if (typeof gate === "string") redirect(clubUrl(gate));
  await run("insert into club_members (user_id, club_id, joined_at, start_equity) values (?, ?, ?, ?)", [gate.id, club.id, new Date().toISOString(), gate.equity]);
  await refresh();
  redirect(clubUrl());
}

export async function leaveClub() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const membership = await get<{ club_id: string }>("select club_id from club_members where user_id = ?", [user.id]);
  if (membership) {
    await run("delete from club_members where user_id = ?", [user.id]);
    const left = await all<{ user_id: string }>("select user_id from club_members where club_id = ?", [membership.club_id]);
    // An empty club (and its code) goes away.
    if (!left.length) await run("delete from clubs where id = ?", [membership.club_id]);
  }
  await refresh();
  redirect(clubUrl());
}
