import { Suspense } from "react";
import Link from "next/link";
import { addWatch, removeWatch } from "@/lib/actions";
import { Spark } from "@/components/client";
import { Why } from "@/components/why";
import { COMPANIES } from "@/lib/catalog";
import { explainMetric, explainTickerMove } from "@/lib/engine/explain";
import { money, signedPct } from "@/lib/format";
import { pageWorld } from "@/lib/page-world";

export const metadata = { title: "Watchlist" };

export default function Page({ searchParams }: { searchParams: Promise<{ error?: string; t?: string }> }) {
  return <Suspense fallback={<p className="muted">Loading watchlist…</p>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: Promise<{ error?: string; t?: string }> }) {
  const query = await searchParams;
  const world = await pageWorld();
  return (
    <div className="grid">
      <header>
        <p className="kicker">Watchlist</p>
        <h1>Names you are following</h1>
        <p className="muted">Separate from the portfolio. Add a ticker you know. The brief still mentions them when a story does.</p>
      </header>
      <form className="row" action={addWatch}>
        <label className="field">Add a ticker<input name="ticker" placeholder="COST" aria-label="Ticker to add" autoCapitalize="characters" autoCorrect="off" /></label>
        <button className="btn" type="submit">Add</button>
      </form>
      {query.error === "unknown" ? <p className="down" role="alert">Ticq does not have data for {query.t || "that ticker"} yet. Try a name like AAPL, COST, or NKE.</p> : null}
      {query.error === "empty" ? <p className="down" role="alert">Type a ticker first, like COST.</p> : null}
      <div className="grid">
        {world.watch.map((ticker) => {
          const quote = world.quotes[ticker];
          const company = world.companies[ticker];
          const change = quote ? quote.price / quote.prev_close - 1 : 0;
          const spark = (world.candles[ticker] ?? []).slice(-24).map((bar) => bar.close);
          const why = explainTickerMove({
            ticker,
            name: company?.name ?? ticker,
            changePct: change,
            stories: world.stories,
            companies: COMPANIES,
            sectorName: company?.sector,
            sectorChange: world.sectors.find((sector) => sector.name === company?.sector)?.changePct,
            marketChange: world.markets.find((item) => item.symbol === "SPX")?.changePct,
          });
          const quoteWhy = explainMetric(quote?.live ? "live" : "sample");
          return (
            <article key={ticker} className="card row" style={{ justifyContent: "space-between" }}>
              <div>
                <Link className="watch-link" href={`/watchlist/${ticker}`}><strong>{ticker}</strong> {company?.name}</Link>
                <p className="muted">{company?.plain}</p>
              </div>
              <div>
                <Spark values={spark} up={change >= 0} />
                <div className="num">{quote ? money(quote.price, 2) : "—"} {signedPct(change)} {quote?.live ? "· Live" : ""}</div>
                <Why {...why} />
                <Why {...quoteWhy} />
                <form action={removeWatch}>
                  <input type="hidden" name="ticker" value={ticker} />
                  <button type="submit" className="btn-ghost" aria-label={`Remove ${ticker} from watchlist`}>Remove</button>
                </form>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
