import { Suspense } from "react";
import Link from "next/link";
import { pageWorld } from "@/lib/page-world";
import { searchStocks } from "@/lib/stock-search";
import { LESSONS } from "@/lib/catalog";

export const metadata = { title: "Search" };

export default function Page({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  return <Suspense fallback={<p className="muted">Searching…</p>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const q = ((await searchParams).q || "").trim().slice(0, 60);
  const lower = q.toLowerCase();
  const world = await pageWorld();
  const stories = q
    ? world.stories.filter((story) => `${story.headline} ${story.takeaway} ${story.tickers.join(" ")}`.toLowerCase().includes(lower))
    : [];
  const stocks = q ? await searchStocks(q, 10).catch(() => []) : [];
  const lessons = q ? LESSONS.filter((lesson) => `${lesson.title} ${lesson.dek}`.toLowerCase().includes(lower)) : [];
  return (
    <div className="grid page">
      <h1>Search</h1>
      <form action="/search" role="search" className="add-row">
        <input name="q" type="search" defaultValue={q} placeholder="Stocks, companies, news, lessons" aria-label="Search" />
        <button className="btn" type="submit">Search</button>
      </form>
      {!q ? <p className="muted">Type a ticker, company, news topic, or lesson.</p> : null}
      {q && !stories.length && !stocks.length && !lessons.length ? <p className="muted">No matches for “{q}”.</p> : null}
      {stocks.length ? (
        <section className="grid">
          <h2 className="small faint">Stocks</h2>
          <div className="list">
            {stocks.map((entry) => {
              const ticker = entry.ticker;
              return (
                <Link key={entry.ticker} className="list-row link-row" href={`/research/${encodeURIComponent(ticker)}`}>
                  <span className="row-title"><span className="ticker">{ticker}</span> <span className="faint small">{entry.name}</span></span>
                  <span className="chev" aria-hidden="true">›</span>
                </Link>
              );
            })}
          </div>
        </section>
      ) : null}
      {stories.length ? (
        <section className="grid">
          <h2 className="small faint">Stories</h2>
          <div className="list">
            {stories.map((story) => (
              <Link key={story.id} className="list-row link-row" href={`/story/${encodeURIComponent(story.id)}`}>
                <span style={{ minWidth: 0 }}><span className="row-title">{story.headline}</span><span className="faint small">{story.takeaway}</span></span>
                <span className="chev" aria-hidden="true">›</span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
      {lessons.length ? (
        <section className="grid">
          <h2 className="small faint">Learn</h2>
          {lessons.map((lesson) => <p key={lesson.slug}><Link href={`/learn/${lesson.slug}`}><strong>{lesson.title}</strong></Link> — {lesson.dek}</p>)}
        </section>
      ) : null}
    </div>
  );
}
