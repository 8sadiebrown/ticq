import { io } from "next/cache";
import { Suspense } from "react";
import { PlayButton, SilentModeHint } from "@/components/client";
import { StoryCard } from "@/components/story";
import { COMPANIES } from "@/lib/catalog";
import { linksForStory } from "@/lib/engine/explain";
import { buildBriefScripts, wordCount } from "@/lib/engine/market";
import { scoreImpact } from "@/lib/engine/stories";
import { longDate, money } from "@/lib/format";
import { pageWorld } from "@/lib/page-world";
import { getTodaysBriefAudio } from "@/lib/tts/brief-audio";
import { greetingForHour, zonedParts } from "@/lib/engine/time";

export const metadata = { title: "Your 7am Brief" };

const STRIP = [
  ["SPX", "S&P 500"],
  ["NDX", "Nasdaq"],
  ["DJI", "Dow"],
  ["US10Y", "10Y"],
  ["WTI", "Oil"],
  ["DXY", "Dollar"],
  ["BTC", "Bitcoin"],
] as const;

function sectionFor(story: { category?: string; headline: string; sectors?: string[] }) {
  const text = `${story.category ?? ""} ${story.headline} ${(story.sectors ?? []).join(" ")}`.toLowerCase();
  if (/fed|fomc|rate|central|yield/.test(text)) return "Rates & central banks";
  if (/oil|opec|energy|commod/.test(text)) return "Energy";
  if (/chip|tech|nvidia|semi|packag/.test(text)) return "Tech";
  if (/china|dollar|fx|global|job|cpi|macro/.test(text)) return "Global";
  if (/earn|netflix|card|bank/.test(text)) return "Companies";
  return "More stories";
}

export default function Page({ searchParams }: { searchParams: Promise<{ open?: string; book?: string }> }) {
  return (
    <Suspense fallback={<div className="grid"><div className="skeleton h" /><div className="skeleton block" /><div className="skeleton block" /></div>}>
      <Brief searchParams={searchParams} />
    </Suspense>
  );
}

async function Brief({ searchParams }: { searchParams: Promise<{ open?: string; book?: string }> }) {
  await io();
  const query = await searchParams;
  const world = await pageWorld(query.book);
  const now = new Date();
  const dateLabel = longDate(now, world.user.timezone);
  const parts = zonedParts(now, world.user.timezone);
  const hello = greetingForHour(parts.hour);
  const first = world.user.name.split(" ")[0] || "there";
  const stories = world.stories.map((story) => ({ ...story, impactScore: scoreImpact(story, now) }));
  const scripts = buildBriefScripts({
    dateLabel,
    firstName: first,
    stories: stories.map((story) => ({ headline: story.headline, takeaway: story.takeaway })),
    portfolioLine: world.today.takeaway,
  });
  // When the morning job has made today's shared MP3, "Play brief" plays that recording instead of the phone's voice.
  const recording = await getTodaysBriefAudio(now).catch(() => null);
  const minutes = Math.max(2, Math.round(wordCount(recording?.script ?? scripts.full) / 150));
  const spokenTracks = [
    { id: "intro", title: "Your 7am Brief", text: `${hello} ${first}. This is your Ticq 7am Brief for ${dateLabel}.` },
    ...stories.map((story) => ({ id: story.id, title: story.headline, text: `${story.headline}. ${story.takeaway} ${story.meansForYou}` })),
    { id: "book", title: "Your portfolio today", text: `${world.today.takeaway} ${world.today.meansForYou}` },
    { id: "outro", title: "Close", text: "That is your 7am Brief. Ticq is educational. It is not investment advice." },
  ];
  const fullTracks = recording
    ? [{ id: "recording", title: "Your 7am Brief", text: recording.script, audioUrl: recording.url }]
    : spokenTracks;
  const top = stories.slice(0, 3);
  const groups = new Map<string, typeof stories>();
  for (const story of stories.slice(3)) {
    const name = sectionFor(story);
    groups.set(name, [...(groups.get(name) ?? []), story]);
  }
  const helped = world.impact.summary.helped;
  const hurt = world.impact.summary.hurt;
  return (
    <div className="grid">
      <header>
        <p className="kicker">{hello}, {first}</p>
        <h1>Your 7am Brief</h1>
        <p className="muted">{dateLabel} · {world.user.timezone} · {world.label}</p>
        <div className="row" style={{ marginTop: 12 }}>
          <PlayButton tracks={fullTracks} label={`Play brief · ${minutes} min`} />
          <PlayButton tracks={[{ id: "quick", title: "Two minutes", text: scripts.quick }]} label="2-min quick listen" />
          <SilentModeHint />
        </div>
      </header>
      <div className="ticker-strip" aria-label="Market strip">
        {STRIP.map(([symbol, label]) => {
          const quote = world.markets.find((item) => item.symbol === symbol);
          const change = quote?.changePct ?? 0;
          return (
            <article key={symbol} className="ticker-card">
              <div className="faint">{label}</div>
              <div className="num" style={{ fontWeight: 700 }}>{quote ? quote.price.toLocaleString() : "—"}</div>
              <div className={change >= 0 ? "up" : "down"}>{change >= 0 ? "↑" : "↓"} {(change * 100).toFixed(1)}%</div>
              <svg viewBox="0 0 80 24" width="80" height="24" aria-hidden="true">
                <path d={`M2 16 L78 ${16 - Math.max(-12, Math.min(12, change * 180))}`} fill="none" stroke={change >= 0 ? "var(--up)" : "var(--down)"} strokeWidth="2" />
              </svg>
            </article>
          );
        })}
      </div>
      <section className="panel" aria-labelledby="portfolio-today">
        <p className="kicker" id="portfolio-today">Your portfolio today</p>
        <h2 className="num">{money(world.impact.summary.netDollar)} net illustrated impact</h2>
        <p className="muted">{helped} leaning up · {hurt} leaning down. {world.today.meansForYou}</p>
        <div className="grid">
          {world.impact.ranking.slice(0, 4).map((row) => (
            <div key={row.ticker} className="row" style={{ justifyContent: "space-between" }}>
              <strong className="ticker">{row.ticker}</strong>
              <span className={row.netDollar >= 0 ? "up num" : "down num"}>{row.netDollar >= 0 ? "↑" : "↓"} {money(row.netDollar)}</span>
            </div>
          ))}
        </div>
      </section>
      <section className="grid">
        <h2>Top stories</h2>
        {top.map((story) => (
          <StoryCard key={story.id} story={story} impactScore={story.impactScore} links={linksForStory(story, COMPANIES)} chains={world.impact.chains.filter((chain) => chain.storyId === story.id)} />
        ))}
      </section>
      {[...groups.entries()].map(([name, items]) => (
        <section key={name} className="grid">
          <h2>{name}</h2>
          {items.map((story) => (
            <StoryCard key={story.id} story={story} impactScore={story.impactScore} links={linksForStory(story, COMPANIES)} chains={world.impact.chains.filter((chain) => chain.storyId === story.id)} />
          ))}
        </section>
      ))}
      {query.open === "1" && top[0] ? <p className="faint">Open a card for the full note, what it means for you, and the impact chain.</p> : null}
    </div>
  );
}
