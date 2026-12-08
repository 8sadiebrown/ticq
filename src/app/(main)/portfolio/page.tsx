import { Suspense } from "react";
import Link from "next/link";
import { Disclosure, ViewSwitch } from "@/components/client";
import { Why } from "@/components/why";
import { importHoldings, trade } from "@/lib/actions";
import { COMPANIES } from "@/lib/catalog";
import { attributeDay, explainTickerMove } from "@/lib/engine/explain";
import { money, signedPct } from "@/lib/format";
import { pageWorld } from "@/lib/page-world";

export const metadata = { title: "Portfolio" };

export default function Page({ searchParams }: { searchParams: Promise<{ book?: string; error?: string }> }) {
  return <Suspense fallback={<p className="muted">Loading portfolio…</p>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: Promise<{ book?: string; error?: string }> }) {
  const query = await searchParams;
  const world = await pageWorld(query.book);
  const alerts = world.notifications.filter((item) => !query.book || query.book === "combined" || world.holdings.some((holding) => holding.ticker === item.ticker));
  const storyNotes = world.stories.map((story) => ({ headline: story.headline, takeaway: story.takeaway, detail: story.detail, direct: story.direct }));
  const attribution = attributeDay(world.holdings, storyNotes, COMPANIES);
  const marketChange = world.markets.find((item) => item.symbol === "SPX")?.changePct;
  return (
    <div className="grid">
      <header>
        <p className="kicker">Portfolio</p>
        <h1>{world.label}</h1>
        <p className="muted">Practice only, real holdings only, or both. The brief, impact engine, alerts, insights, earnings, dividends, and the Sunday recap read this same book.</p>
        {world.both ? <ViewSwitch view={world.view} /> : null}
        {!world.both ? <p className="faint">Turn on the other book in Settings whenever you want it.</p> : null}
        {query.error ? <p className="down">{query.error}</p> : null}
      </header>
      <section className="grid cards">
        <article className="card"><p className="faint">Market value plus cash</p><p className="num" style={{ fontSize: 28 }}>{money(world.equity, 0)}</p></article>
        <article className="card"><p className="faint">Cash in this view</p><p className="num" style={{ fontSize: 28 }}>{money(world.cash.total, 0)}</p></article>
        <article className="card"><p className="faint">Sample period return</p><p className="num" style={{ fontSize: 28 }}>{signedPct(world.portReturn)}</p><p className="faint">Benchmark {signedPct(world.benchReturn)}</p></article>
      </section>
      <section className="panel">
        <h2>Holdings</h2>
        <Why line={attribution.line} detail={attribution.detail} meansForYou={attribution.meansForYou} />
        {world.sources.quotes === "live" ? <p className="faint">Share prices are live from Finnhub. The period return above still uses sample history.</p> : null}
        <div className="holdings-cards">
          {world.holdings.map((holding) => (
            <article key={holding.ticker} className="holding-card">
              <div className="row" style={{ justifyContent: "space-between" }}>
                <Link href={`/watchlist/${holding.ticker}`}><strong className="ticker">{holding.ticker}</strong> {holding.name}</Link>
                <span className="num">{money(holding.price, 2)}</span>
              </div>
              <div className="stats">
                <div><span className="faint">Shares</span><div className="num">{holding.shares}</div></div>
                <div><span className="faint">Day</span><div className={holding.day >= 0 ? "up num" : "down num"}>{money(holding.day, 0)}</div></div>
                <div><span className="faint">Total</span><div className={holding.total >= 0 ? "up num" : "down num"}>{money(holding.total, 0)}</div></div>
              </div>
              <p className="faint" style={{ margin: 0 }}>{holding.books.join(" + ")}</p>
              <Why {...explainTickerMove({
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
              })} />
            </article>
          ))}
        </div>
        <table className="holdings-table">
          <thead><tr><th>Name</th><th>Book</th><th>Shares</th><th>Price</th><th>Day</th><th>Total</th></tr></thead>
          <tbody>
            {world.holdings.map((holding) => (
              <tr key={holding.ticker}>
                <td><Link href={`/watchlist/${holding.ticker}`}><strong>{holding.ticker}</strong> {holding.name}</Link><Why {...explainTickerMove({ ticker: holding.ticker, name: holding.name, changePct: holding.changePct, day: holding.day, stories: storyNotes, companies: COMPANIES, sectorName: holding.sector, sectorChange: world.sectors.find((sector) => sector.name === holding.sector)?.changePct, marketChange })} /></td>
                <td>{holding.books.join(" + ")}</td>
                <td className="num">{holding.shares}</td>
                <td className="num">{money(holding.price, 2)}</td>
                <td className={holding.day >= 0 ? "up num" : "down num"}>{money(holding.day, 0)}</td>
                <td className={holding.total >= 0 ? "up num" : "down num"}>{money(holding.total, 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {world.holdings.length === 0 ? <p>This book is empty. Start a practice portfolio or import a CSV of real holdings.</p> : null}
      </section>
      {(world.view === "practice" || (!world.user.use_real && world.user.use_practice)) && world.user.use_practice ? (
        <section className="grid split">
          <form className="panel grid" action={trade}>
            <h2>Practice trade</h2>
            <p className="muted">Fills use the sample price. Cash started at $10,000.</p>
            <label className="field">Ticker<input name="ticker" defaultValue="AAPL" required /></label>
            <label className="field">Shares<input name="shares" type="number" min="0.01" step="0.01" defaultValue="1" /></label>
            <label className="field">Price<input name="price" type="number" step="0.01" defaultValue={world.quotes.AAPL?.price ?? 100} /></label>
            <div className="row">
              <button className="btn" name="side" value="buy" type="submit">Buy</button>
              <button className="btn-ghost" name="side" value="sell" type="submit">Sell</button>
            </div>
          </form>
          <div className="panel">
            <h2>{world.club?.name}</h2>
            <p className="muted">Join code <span className="num">{world.club?.code}</span>. Practice returns only. Fake money.</p>
            <table>
              <tbody>
                <tr><td>You</td><td className="num">{world.practiceReturn === null ? "—" : signedPct(world.practiceReturn)}</td></tr>
                {world.club?.members.map((member) => (
                  <tr key={member.name}><td>{member.name}</td><td className="num">{signedPct(member.returnPct)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
      {world.user.use_real && world.view !== "practice" ? (
        <form className="panel grid" action={importHoldings}>
          <h2>Import real holdings</h2>
          <p className="muted">CSV with ticker, shares, cost_basis, purchase_date. Brokerage sync appears when SnapTrade or Plaid keys are set.</p>
          <textarea name="csv" rows={5} defaultValue={"ticker,shares,cost_basis,purchase_date\nAAPL,4,190,2024-06-01"} />
          <button className="btn" type="submit">Import into real book</button>
        </form>
      ) : null}
      <section className="panel">
        <h2>Impact on this book</h2>
        {world.impact.chains.slice(0, 4).map((chain) => (
          <div key={`${chain.storyId}-${chain.ticker}`} style={{ marginTop: 12 }}>
            <Disclosure takeaway={chain.takeaway} meansForYou={chain.meansForYou} label={`See the chain for ${chain.ticker}`}>
              <p>{chain.detail}</p>
            </Disclosure>
          </div>
        ))}
        <p><Link href="/portfolio/impact">Open the impact map</Link></p>
      </section>
      <section className="panel">
        <h2>Alerts for these holdings</h2>
        {alerts.length === 0 ? <p className="muted">No alerts yet for this view.</p> : null}
        {alerts.map((alert) => (
          <article key={alert.id} style={{ marginTop: 8 }}>
            <strong>{alert.title}</strong>
            <p className="muted">{alert.body}</p>
          </article>
        ))}
        <p><Link href="/alerts">Alert settings</Link></p>
      </section>
    </div>
  );
}
