import { Suspense } from "react";
import Link from "next/link";
import { ViewSwitch } from "@/components/client";
import { holdingChips, signedDollars } from "@/components/story";
import { importHoldings, trade } from "@/lib/actions";
import { COMPANIES } from "@/lib/catalog";
import { cleanCopy } from "@/lib/copy";
import { explainTickerMove } from "@/lib/engine/explain";
import { money, signedPct } from "@/lib/format";
import { pageWorld } from "@/lib/page-world";

export const metadata = { title: "Portfolio" };

export default function Page({ searchParams }: { searchParams: Promise<{ book?: string; error?: string }> }) {
  return <Suspense fallback={<div className="grid"><div className="skeleton h" /><div className="skeleton block" /></div>}><Body searchParams={searchParams} /></Suspense>;
}

function alertTitle(title: string) {
  const out = title.replace(/^Ticq\s*·\s*/i, "");
  return out.charAt(0).toUpperCase() + out.slice(1);
}

async function Body({ searchParams }: { searchParams: Promise<{ book?: string; error?: string }> }) {
  const query = await searchParams;
  const world = await pageWorld(query.book);
  const alerts = world.notifications.filter((item) => !query.book || query.book === "combined" || world.holdings.some((holding) => holding.ticker === item.ticker));
  const storyNotes = world.stories.map((story) => ({ headline: story.headline, takeaway: story.takeaway, detail: story.detail, direct: story.direct }));
  const marketChange = world.markets.find((item) => item.symbol === "SPX")?.changePct;
  const day = world.holdings.reduce((sum, holding) => sum + holding.day, 0);
  const dayPct = world.equity - day > 0 ? day / (world.equity - day) : 0;
  const practiceOn = (world.view === "practice" || (!world.user.use_real && world.user.use_practice)) && Boolean(world.user.use_practice);
  const realOn = Boolean(world.user.use_real) && world.view !== "practice";
  // One row per story that reaches this book, biggest dollar effect first.
  const byStory = new Map<string, typeof world.impact.chains>();
  for (const chain of world.impact.chains) byStory.set(chain.storyId, [...(byStory.get(chain.storyId) ?? []), chain]);
  const topStories = [...byStory.entries()]
    .map(([id, chains]) => ({ id, chains, weight: chains.reduce((sum, chain) => sum + Math.abs(chain.estimatedDollar), 0) }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 3);
  return (
    <div className="grid page">
      <header className="page-head">
        <p className="kicker">Portfolio · {world.label}</p>
        <p className="big num">{money(world.equity, 0)}</p>
        <p className={`num ${day >= 0 ? "up" : "down"}`} style={{ margin: 0, fontWeight: 650 }}>{signedDollars(day)} ({signedPct(dayPct)}) today</p>
        {world.both ? <div style={{ marginTop: 12 }}><ViewSwitch view={world.view} /></div> : null}
        {query.error ? <p className="down">{query.error}</p> : null}
      </header>

      <section className="stat-grid">
        <div className="stat"><span className="faint small">Cash</span><strong className="num">{money(world.cash.total, 0)}</strong></div>
        <div className="stat">
          <span className="faint small">Return vs S&amp;P</span>
          <strong className={`num ${world.portReturn >= world.benchReturn ? "up" : "down"}`}>{signedPct(world.portReturn)}</strong>
          <span className="faint small">S&amp;P {signedPct(world.benchReturn)}</span>
        </div>
      </section>

      <section className="grid" aria-labelledby="holdings">
        <h2 id="holdings">Holdings</h2>
        {world.holdings.length ? (
          <div className="list">
            {world.holdings.map((holding) => {
              const why = cleanCopy(explainTickerMove({
                ticker: holding.ticker,
                name: holding.name,
                changePct: holding.changePct,
                day: holding.day,
                stories: storyNotes,
                companies: COMPANIES,
                sectorName: holding.sector,
                sectorChange: world.sectors.find((sector) => sector.name === holding.sector)?.changePct,
                marketChange,
                earningsSoon: world.earnings.some((event) => event.ticker === holding.ticker && event.status === "upcoming"),
              }).line);
              return (
                <Link key={holding.ticker} href={`/watchlist/${holding.ticker}`} className="list-row link-row">
                  <span style={{ minWidth: 0 }}>
                    <span className="row-title"><span className="ticker">{holding.ticker}</span> <span className="faint small">{holding.shares} sh</span></span>
                    <span className="row-sub clamp-2">{why}</span>
                  </span>
                  <span className="row-end">
                    <span className="num strong">{money(holding.value, 0)}</span>
                    <span className={`num small ${holding.changePct >= 0 ? "up" : "down"}`}>{signedPct(holding.changePct)}</span>
                  </span>
                </Link>
              );
            })}
          </div>
        ) : (
          <p className="muted">This book is empty. Make a practice trade or import holdings below.</p>
        )}
      </section>

      {topStories.length ? (
        <section className="grid" aria-labelledby="news-impact">
          <div className="section-head">
            <h2 id="news-impact">News moving your book</h2>
            <Link className="see-all" href="/portfolio/impact">Impact map</Link>
          </div>
          <div className="list">
            {topStories.map((row) => (
              <Link key={row.id} href={`/story/${encodeURIComponent(row.id)}`} className="list-row link-row">
                <span style={{ minWidth: 0 }}>
                  <span className="row-title clamp-2">{row.chains[0].headline}</span>
                  <span className="chips" style={{ marginTop: 6 }}>
                    {holdingChips(row.chains).slice(0, 3).map((chip) => (
                      <span key={chip.ticker} className={`tchip ${chip.dollar >= 0 ? "up" : "down"}`}>{chip.ticker} {signedDollars(chip.dollar)}</span>
                    ))}
                  </span>
                </span>
                <span className="chev" aria-hidden="true">›</span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {alerts.length ? (
        <section className="grid" aria-labelledby="book-alerts">
          <div className="section-head">
            <h2 id="book-alerts">Recent alerts</h2>
            <Link className="see-all" href="/alerts">All alerts</Link>
          </div>
          <div className="list">
            {alerts.slice(0, 3).map((alert) => (
              <Link key={alert.id} href="/alerts" className="list-row link-row">
                <span style={{ minWidth: 0 }}>
                  <span className="row-title clamp-2">{alertTitle(alert.title)}</span>
                  {cleanCopy(alert.body) ? <span className="row-sub clamp-2">{cleanCopy(alert.body)}</span> : null}
                </span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {practiceOn ? (
        <details className="panel panel-details">
          <summary>Practice trade</summary>
          <form className="grid" action={trade} style={{ marginTop: 8 }}>
            <p className="muted small" style={{ margin: 0 }}>Fake money. Cash started at $10,000.</p>
            <label className="field">Ticker<input name="ticker" defaultValue="AAPL" required /></label>
            <label className="field">Shares<input name="shares" type="number" min="0.01" step="0.01" defaultValue="1" /></label>
            <label className="field">Price<input name="price" type="number" step="0.01" defaultValue={world.quotes.AAPL?.price ?? 100} /></label>
            <div className="row">
              <button className="btn" name="side" value="buy" type="submit">Buy</button>
              <button className="btn-ghost" name="side" value="sell" type="submit">Sell</button>
            </div>
          </form>
        </details>
      ) : null}
      {practiceOn && world.club ? (
        <details className="panel panel-details">
          <summary>{world.club.name}</summary>
          <div className="list flush">
            <div className="list-row"><span>You</span><span className="num">{world.practiceReturn === null ? "—" : signedPct(world.practiceReturn)}</span></div>
            {world.club.members.map((member) => (
              <div key={member.name} className="list-row"><span>{member.name}</span><span className="num">{signedPct(member.returnPct)}</span></div>
            ))}
          </div>
          <p className="faint small">Join code <span className="num">{world.club.code}</span></p>
        </details>
      ) : null}
      {realOn ? (
        <details className="panel panel-details">
          <summary>Import real holdings</summary>
          <form className="grid" action={importHoldings} style={{ marginTop: 8 }}>
            <p className="muted small" style={{ margin: 0 }}>Paste a CSV: ticker, shares, cost_basis, purchase_date.</p>
            <textarea name="csv" rows={5} defaultValue={"ticker,shares,cost_basis,purchase_date\nAAPL,4,190,2024-06-01"} />
            <button className="btn" type="submit">Import</button>
          </form>
        </details>
      ) : null}
    </div>
  );
}
