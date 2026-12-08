import { io } from "next/cache";
import { readMacro } from "@/lib/fred";
import { asOfLabel } from "@/lib/engine/macro";
import { Suspense } from "react";
import { after } from "next/server";
import { rankForBrief } from "@/lib/summaries/rank";
import { ensureSummaries } from "@/lib/summaries/store";
import { firstSentences } from "@/lib/summaries/extract";
import Link from "next/link";
import { PlayButton, SilentModeHint } from "@/components/client";
import { WorthWatching } from "@/components/watching";
import { startPractice } from "@/lib/actions";
import { refreshFeeds } from "@/lib/premium";
import { worthWatching } from "@/lib/engine/watching";
import { signedDollars, StoryCard } from "@/components/story";
import { saveEdition, snapshotOf } from "@/lib/story-read";
import { buildBriefScripts, wordCount } from "@/lib/engine/market";
import { scoreImpact } from "@/lib/engine/stories";
import { longDate, signedPct } from "@/lib/format";
import { pageWorld } from "@/lib/page-world";
import { getTodaysBriefAudio } from "@/lib/tts/brief-audio";
import { filterBriefStories } from "@/lib/engine/relevance";
import { readBriefLabels } from "@/lib/relevance-gemini";
import { greetingForHour, localDateKeyInZone, zonedParts } from "@/lib/engine/time";

export const metadata = { title: "Your 7am Brief" };

/** How many stories the brief shows; the rest stay out of the way. */
const SHOWN = 12;



function sectionFor(story: { category?: string; headline: string; sectors?: string[] }) {
  const text = `${story.category ?? ""} ${story.headline} ${(story.sectors ?? []).join(" ")}`.toLowerCase();
  if (/fed|fomc|rate|central|yield/.test(text)) return "Rates & central banks";
  if (/oil|opec|energy|commod/.test(text)) return "Energy";
  if (/chip|tech|nvidia|semi|packag/.test(text)) return "Tech";
  if (/china|dollar|fx|global|job|cpi|macro/.test(text)) return "Global";
  if (/earn|netflix|card|bank/.test(text)) return "Companies";
  return "More stories";
}

export default function Page({ searchParams }: { searchParams: Promise<{ book?: string }> }) {
  return (
    <Suspense fallback={<div className="grid"><div className="skeleton h" /><div className="skeleton block" /><div className="skeleton block" /></div>}>
      <Brief searchParams={searchParams} />
    </Suspense>
  );
}

async function Brief({ searchParams }: { searchParams: Promise<{ book?: string }> }) {
  await io();
  const query = await searchParams;
  const world = await pageWorld(query.book);
  const tenYear = (await readMacro().catch(() => null))?.items.find((item) => item.id === "us10y");
  const now = new Date();
  const dateLabel = longDate(now, world.user.timezone);
  const parts = zonedParts(now, world.user.timezone);
  const hello = greetingForHour(parts.hour);
  const first = world.user.name.split(" ")[0] || "there";
  // The brief (text and spoken) keeps market-relevant stories whose summary matches the headline.
  const briefLabels = await readBriefLabels(world.stories.map((story) => story.id)).catch(() => ({}));
  const stories = filterBriefStories(world.stories, briefLabels).map((story) => ({ ...story, impactScore: scoreImpact(story, now) }));
  const scripts = buildBriefScripts({
    dateLabel,
    firstName: first,
    stories: stories.map((story) => ({ headline: story.headline, takeaway: firstSentences(story.summary, 1) || story.takeaway })),
    portfolioLine: world.personal ? world.today.takeaway : "",
  });
  // When the morning job has made today's shared MP3, "Play brief" plays that recording instead of the phone's voice.
  const recording = await getTodaysBriefAudio(now).catch(() => null);
  const minutes = Math.max(2, Math.round(wordCount(recording?.script ?? scripts.full) / 150));
  const spokenTracks = [
    { id: "intro", title: "Your 7am Brief", text: `${hello} ${first}. This is your Ticq 7am Brief for ${dateLabel}.` },
    ...stories.map((story) => ({ id: story.id, title: story.headline, text: `${story.headline}. ${firstSentences(story.summary, 2) || story.takeaway} ${story.meansForYou}` })),
    ...(world.personal ? [{ id: "book", title: "Your portfolio today", text: `${world.today.takeaway} ${world.today.meansForYou}` }] : []),
    { id: "outro", title: "Close", text: "That is your 7am Brief. Ticq is educational. It is not investment advice." },
  ];
  const fullTracks = recording
    ? [{ id: "recording", title: "Your 7am Brief", text: recording.script, audioUrl: recording.url }]
    : spokenTracks;
  // What you see: stories that reach your holdings first (biggest dollar effect), then the rest by importance.
  const reach = new Map<string, number>();
  for (const chain of world.impact.chains) reach.set(chain.storyId, (reach.get(chain.storyId) ?? 0) + Math.abs(chain.estimatedDollar));
  const shown = rankForBrief(stories, reach, SHOWN);
  // Live stories still missing a summary get one fetched after this page is sent (cached for everyone).
  after(() => ensureSummaries(shown.filter((story) => story.live && !story.summary), { budget: 6, deadlineMs: 25_000 }).catch(() => undefined));
  // Subscribed publishers' headline feeds that are missing or old get refreshed after the page is sent.
  if (world.staleFeeds.length) after(() => refreshFeeds(world.staleFeeds, { deadlineMs: 15_000 }).catch(() => undefined));
  const ideas = worthWatching({ stories, companies: world.companies, limit: 5 });
  const top = shown.slice(0, 3);
  const groups = new Map<string, typeof stories>();
  for (const story of shown.slice(3)) {
    const name = sectionFor(story);
    groups.set(name, [...(groups.get(name) ?? []), story]);
  }
  // The saved edition is shared by everyone, so it never includes a reader's subscribed-publisher stories.
  await saveEdition(localDateKeyInZone(now, world.user.timezone), shown.filter((story) => !(story as { subscribed?: boolean }).subscribed).map(snapshotOf)).catch(() => undefined);
  const chainsOf = (id: string) => world.impact.chains.filter((chain) => chain.storyId === id);
  const net = world.impact.summary.netDollar;
  const helped = world.impact.summary.helped;
  const hurt = world.impact.summary.hurt;
  const movers = world.impact.ranking.filter((row) => Math.round(row.netDollar) !== 0).slice(0, 4);
  return (
    <div className="grid page">
      <header className="page-head">
        <p className="kicker">{hello}, {first}</p>
        <Link href="/brief/read" className="brief-title-link" aria-label="Read your 7am Brief as text">
          <h1>Your 7am Brief</h1>
          <span className="read-hint">Read the brief ›</span>
        </Link>
        <p className="muted">{dateLabel}</p>
        <div className="row" style={{ marginTop: 14 }}>
          <PlayButton tracks={fullTracks} label={`Play brief · ${minutes} min`} />
          <PlayButton tracks={[{ id: "quick", title: "Two minutes", text: scripts.quick }]} label="2-min version" ghost />
        </div>
        <SilentModeHint />
      </header>
      <div className="strip-wrap">
        <div className="ticker-strip five" aria-label="Markets">
          {world.indexes.map((item) => (
            <Link key={item.id} className="ticker-card" href="/markets">
              <span className="faint">{item.name}</span>
              {item.changePct === null ? (
                <span className="num faint">Unavailable</span>
              ) : (
                <span className={`num big ${item.changePct >= 0 ? "up" : "down"}`}>{signedPct(item.changePct)}</span>
              )}
              <span className="via">via {item.fund}{item.price ? ` · $${item.price.toFixed(2)}` : ""}</span>
            </Link>
          ))}
          {tenYear ? (
            <Link className="ticker-card" href="/markets">
              <span className="faint">10-yr Treasury</span>
              <span className="num big">{tenYear.value.toFixed(2)}%</span>
              <span className="via">as of {asOfLabel(tenYear.asOf, tenYear.cadence)}</span>
            </Link>
          ) : null}
        </div>
        <p className="faint small strip-note">Each index tile shows a fund that tracks it (the ticker after &quot;via&quot;). The % move matches the index closely; the price is the fund&apos;s.</p>
      </div>
      {!world.personal ? (
        <section className="cta-card" aria-labelledby="start-practice">
          <h2 id="start-practice">See how the news hits your money</h2>
          <p>Start a practice portfolio with $10,000 in pretend money, or add your real holdings. Ticq then shows how each story reaches the stocks you own.</p>
          <div className="row">
            <form action={startPractice}><button className="btn" type="submit">Start practice with $10k</button></form>
            <Link className="btn-ghost" href="/portfolio?book=real#add" style={{ display: "inline-flex", alignItems: "center" }}>Add real holdings</Link>
          </div>
        </section>
      ) : !world.positions.length ? (
        <section className="cta-card" aria-labelledby="first-trade">
          <h2 id="first-trade">Your practice portfolio is ready</h2>
          <p>Make your first practice trade and the brief will show how today&apos;s news reaches it.</p>
          <div className="row"><Link className="btn" href="/portfolio?book=practice#add" style={{ display: "inline-flex", alignItems: "center" }}>Make a practice trade</Link></div>
        </section>
      ) : null}
      {world.personal && world.positions.length ? (
        <section className="panel" aria-labelledby="portfolio-today">
          <div className="section-head">
            <h2 id="portfolio-today">Your portfolio today</h2>
            <Link href="/portfolio" className="see-all">Portfolio</Link>
          </div>
          <p className="big num"><span className={net >= 0 ? "up" : "down"}>{signedDollars(net)}</span> <span className="faint small">from today&apos;s news</span></p>
          <p className="faint small">{helped} helped · {hurt} hurt</p>
          {movers.length ? (
            <div className="list flush">
              {movers.map((row) => (
                <Link key={row.ticker} href={`/watchlist/${row.ticker}`} className="list-row link-row">
                  <span className="ticker">{row.ticker}</span>
                  <span className={`num ${row.netDollar >= 0 ? "up" : "down"}`}>{signedDollars(row.netDollar)}</span>
                </Link>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}
      <section className="grid" aria-labelledby="top-stories">
        <h2 id="top-stories">{world.personal ? "Top stories" : "Today's market essentials"}</h2>
        <div className="feed">
          {top.map((story) => <StoryCard key={story.id} story={story} chains={chainsOf(story.id)} showWhy={!world.personal} />)}
        </div>
      </section>
      <WorthWatching ideas={ideas} watch={world.watch} />
      {[...groups.entries()].map(([name, items]) => (
        <section key={name} className="grid">
          <h2>{name}</h2>
          <div className="feed">
            {items.map((story) => <StoryCard key={story.id} story={story} chains={chainsOf(story.id)} showWhy={!world.personal} />)}
          </div>
        </section>
      ))}
      <Link className="list-row link-row panel" href="/brief/archive">
        <span className="row-title">Past briefs</span>
        <span className="chev" aria-hidden="true">›</span>
      </Link>
    </div>
  );
}
