import { loadCalendar } from "@/lib/board";
import { all, get, run } from "@/lib/db";
import { evaluateAlerts } from "@/lib/engine/alerts";
import { isMorningBriefDue, isWeeklyRecapDue, localDateKeyInZone } from "@/lib/engine/time";
import { buildWeeklyRecap } from "@/lib/engine/portfolio";
import { bootstrap } from "@/lib/seed";
import { loadSharedStories, loadWorld } from "@/lib/world";
import { classifyBriefStories } from "@/lib/relevance-gemini";
import type { UserRecord } from "@/lib/auth";
import { runBriefAudioTick } from "@/lib/tts/brief-audio";
import { runAiSummaryTick, runSummaryTick, type AiTickResult } from "@/lib/summaries/store";
import { refreshFeeds, subscribedSourcesAnyone } from "@/lib/premium";
import { refreshMacro } from "@/lib/fred";
import { chartsEnabled, warmDaily } from "@/lib/twelvedata";
import { summarizePendingFilings } from "@/lib/filing-gemini";
import { sendIosPush, type ApnsTickResult } from "@/lib/apns";

// Making the daily audio waits on ElevenLabs, so give the tick room.
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const header = request.headers.get("authorization");
  if (secret && header !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!secret && process.env.NODE_ENV === "production") {
    return Response.json({ error: "CRON_SECRET is required in production" }, { status: 401 });
  }
  await bootstrap();
  const users = await all<UserRecord>("select * from users");
  const now = new Date();
  const delivered: string[] = [];
  const briefUsers: string[] = [];
  for (const user of users) {
    try {
    if (isMorningBriefDue(now, user.timezone)) {
      const date = localDateKeyInZone(now, user.timezone);
      const id = `${user.id}:${date}`;
      const existing = await get("select id from documents where kind = 'brief' and id = ?", [id]);
      if (!existing) {
        await run("insert into documents (kind, id, payload) values ('brief', ?, ?)", [
          id,
          JSON.stringify({ userId: user.id, localDate: date, demo: false, createdAt: now.toISOString() }),
        ]);
        await run("insert into notifications (id, user_id, ticker, title, body, read, created_at) values (?, ?, null, ?, ?, 0, ?)", [
          `brief-${id}`,
          user.id,
          "Ticq · Your 7am Brief",
          "Your Ticq 7am Brief is ready.",
          now.toISOString(),
        ]);
        delivered.push(id);
        briefUsers.push(user.id);
      }
    }
    if (isWeeklyRecapDue(now, user.timezone)) {
      const world = await loadWorld(user);
      const recap = buildWeeklyRecap({
        weekLabel: localDateKeyInZone(now, user.timezone),
        practice: user.use_practice ? { kind: "practice", returnPct: world.practiceReturn ?? 0, movers: world.holdings.filter((h) => h.books.includes("practice")).map((h) => ({ ticker: h.ticker, changePct: h.changePct })) } : null,
        real: user.use_real ? { kind: "real", returnPct: world.risk.ok && world.history.length > 5 ? world.history[world.history.length - 1] / world.history[world.history.length - 6] - 1 : 0, movers: world.holdings.filter((h) => h.books.includes("real")).map((h) => ({ ticker: h.ticker, changePct: h.changePct })) } : null,
        events: (await loadCalendar().catch(() => ({ events: [] as { title: string; date: string; importance: string }[] }))).events.filter((event) => event.date >= now.toISOString().slice(0, 10) && event.importance === "high").slice(0, 4).map((event) => ({ title: event.title, when: event.date.slice(0, 10) })),
      });
      await run(
        "insert into documents (kind, id, payload) values ('recap', ?, ?) on conflict(kind, id) do update set payload = excluded.payload",
        [`${user.id}:latest`, JSON.stringify(recap)],
      );
    }
    const world = await loadWorld(user);
    const fired = evaluateAlerts({
      rules: world.rules.filter((rule) => rule.enabled).map((rule) => ({
        id: rule.id,
        ticker: rule.ticker,
        kind: rule.kind as "pct_move",
        threshold: rule.kind === "pct_move" && rule.ticker === "*" ? user.alert_move : rule.threshold === null ? undefined : Number(rule.threshold),
        forms: rule.forms?.split(","),
      })),
      positions: world.positions,
      watchlist: world.watch,
      quotes: Object.fromEntries(Object.values(world.quotes).map((quote) => [quote.ticker, { price: quote.price, changePct: quote.price / quote.prev_close - 1, volume: quote.volume, avgVolume: quote.avg_volume }])),
      events: [],
      impacts: world.impact.chains.map((chain) => ({
        ticker: chain.ticker,
        confidence: chain.confidence,
        magnitude: chain.magnitude,
        direction: chain.direction,
        summary: chain.takeaway,
        storyId: chain.storyId,
      })),
      alreadyFired: world.notifications.map((item) => item.id),
      now,
      timeZone: user.timezone,
      quietStart: user.quiet_start,
      quietEnd: user.quiet_end,
      channels: { inApp: Boolean(user.notify_in_app), push: Boolean(user.notify_push), email: Boolean(user.notify_email) },
    });
    for (const alert of fired) {
      await run("insert into notifications (id, user_id, ticker, title, body, read, created_at) values (?, ?, ?, ?, ?, 0, ?)", [
        alert.key,
        user.id,
        alert.ticker,
        alert.title,
        alert.body,
        now.toISOString(),
      ]);
      if (alert.storyId) {
        // Lets the alert open its story (and show the story's summary) without changing the notifications table.
        await run("insert into documents (kind, id, payload) values ('alert_story', ?, ?) on conflict(kind, id) do nothing", [
          `${user.id}:${alert.key}`,
          JSON.stringify({ storyId: alert.storyId }),
        ]);
      }
    }
    } catch (error) {
      // One bad user row must not stop the tick for everyone else.
      console.error(`tick failed for user ${user.id}`, error);
    }
  }
  // Article summaries and real article links for headlines (bounded; never throws), with the subscribed
  // publishers' public headline feeds refreshed alongside.
  let summaries: Awaited<ReturnType<typeof runSummaryTick>> = { checked: 0, fetched: 0, found: 0 };
  let feeds = { refreshed: 0, items: 0 };
  await Promise.all([
    runSummaryTick({ budget: 8, deadlineMs: 12_000, linkBudget: 12, linkDeadlineMs: 8_000 })
      .then((value) => { summaries = value; })
      .catch((error) => console.error("summary tick failed", error)),
    subscribedSourcesAnyone()
      .then((ids) => refreshFeeds(ids, { deadlineMs: 10_000 }))
      .then((value) => { feeds = value; })
      .catch((error) => console.error("feed refresh failed", error)),
  ]);
  // Optional Gemini rewrite of extracted summaries (no-op without GEMINI_API_KEY).
  let ai: AiTickResult | { enabled: boolean; skipped: string } = { enabled: false, skipped: "error" };
  try {
    ai = await runAiSummaryTick({ calls: 2, deadlineMs: 15_000 });
  } catch (error) {
    console.error("ai summary tick failed", error);
  }
  // Optional Gemini second opinion on which stories belong in the 7am Brief (cached; keyword scorer is the fallback).
  let relevance: { enabled: boolean; labeled: number; skipped?: string } = { enabled: false, labeled: 0, skipped: "error" };
  try {
    relevance = await classifyBriefStories(await loadSharedStories(), { limit: 15, timeoutMs: 10_000 });
  } catch (error) {
    console.error("brief relevance tick failed", error);
  }
  // One shared MP3 for the day's brief. Does nothing unless TTS_ENABLED=true and it is the morning window.
  let audio: { status: string } = { status: "off" };
  try {
    audio = await runBriefAudioTick(process.env, now);
  } catch (error) {
    console.error("brief audio tick failed", error);
    audio = { status: "error" };
  }
  // Economy readings (FRED): refreshed when the stored snapshot is more than six hours old.
  let macro: Awaited<ReturnType<typeof refreshMacro>> = { skipped: "error", fetched: 0, failed: 0 };
  try {
    macro = await refreshMacro();
  } catch (error) {
    console.error("macro refresh failed", error);
  }
  // Daily price history (Twelve Data) for tickers people hold or watch: a few per tick, inside the shared request budget.
  let charts: { enabled: boolean; requested: number; ok: number } = { enabled: chartsEnabled(), requested: 0, ok: 0 };
  if (charts.enabled) {
    try {
      const rows = await all<{ ticker: string }>("select ticker from watchlist union select ticker from positions");
      charts = { enabled: true, ...(await warmDaily(rows.map((row) => row.ticker), 3)) };
    } catch (error) {
      console.error("price history refresh failed", error);
    }
  }
  let filings: { tried: number; done: number } = { tried: 0, done: 0 };
  try {
    filings = await summarizePendingFilings(2);
  } catch (error) {
    console.error("filing summary tick failed", error);
  }
  // iPhone app: tell readers whose 7am Brief just arrived. Skipped entirely until APNs is configured.
  let iosPush: ApnsTickResult | { enabled: boolean; skipped: string } = { enabled: false, skipped: "error" };
  try {
    iosPush = await sendIosPush(briefUsers, { title: "Ticq · Your 7am Brief", body: "Your Ticq 7am Brief is ready.", url: "/brief" });
  } catch (error) {
    console.error("ios push tick failed", error);
  }
  return Response.json({ ok: true, delivered, iosPush, audio: audio.status, summaries, feeds, ai, relevance, macro, charts, filings });
}
