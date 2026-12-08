import { Suspense } from "react";
import { after } from "next/server";
import Link from "next/link";
import { X } from "lucide-react";
import { addWatch, removeWatch } from "@/lib/actions";
import { Spark } from "@/components/client";
import { COMPANIES } from "@/lib/catalog";
import { cleanCopy } from "@/lib/copy";
import { explainTickerMove } from "@/lib/engine/explain";
import { money, signedPct } from "@/lib/format";
import { pageWorld } from "@/lib/page-world";
import { cachedCloses, chartsEnabled, warmDaily } from "@/lib/twelvedata";

export const metadata = { title: "Watchlist" };

export default function Page({ searchParams }: { searchParams: Promise<{ error?: string; t?: string }> }) {
  return <Suspense fallback={<div className="grid"><div className="skeleton h" /><div className="skeleton block" /></div>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: Promise<{ error?: string; t?: string }> }) {
  const query = await searchParams;
  const world = await pageWorld();
  // Sparklines come from stored real daily closes only; missing ones are fetched after the page is sent (a few at a time).
  const closes = await cachedCloses(world.watch);
  if (chartsEnabled()) after(() => warmDaily(world.watch.filter((ticker) => !closes[ticker]), 3).catch(() => undefined));
  return (
    <div className="grid page">
      <header className="page-head">
        <h1>Watchlist</h1>
      </header>
      <form className="add-row" action={addWatch}>
        <input name="ticker" placeholder="Add a ticker, like COST" aria-label="Ticker to add" autoCapitalize="characters" autoCorrect="off" />
        <button className="btn" type="submit">Add</button>
      </form>
      {query.error === "unknown" ? <p className="down" role="alert">Ticq does not have data for {query.t || "that ticker"} yet. Try AAPL, COST, or NKE.</p> : null}
      {query.error === "empty" ? <p className="down" role="alert">Type a ticker first, like COST.</p> : null}
      {world.watch.length ? (
        <div className="list">
          {world.watch.map((ticker) => {
            const quote = world.quotes[ticker];
            const company = world.companies[ticker];
            const change = quote ? quote.price / quote.prev_close - 1 : 0;
            const spark = (closes[ticker] ?? []).slice(-24);
            const why = cleanCopy(explainTickerMove({
              ticker,
              name: company?.name ?? ticker,
              changePct: change,
              stories: world.stories,
              companies: COMPANIES,
              sectorName: company?.sector,
              sectorChange: world.sectors.find((sector) => sector.name === company?.sector)?.changePct,
              marketChange: world.indexes.find((item) => item.id === "SPX")?.changePct ?? undefined,
            }).line);
            return (
              <Link key={ticker} className="list-row link-row" href={company ? `/watchlist/${ticker}` : `/research/${ticker}`}>
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span className="row-title"><span className="ticker">{ticker}</span> {company?.name && company.name !== ticker ? <span className="faint small">{company.name}</span> : null}</span>
                  <span className="row-sub clamp-2">{why}</span>
                </span>
                <span className="spark-cell" aria-hidden="true"><Spark values={spark} up={change >= 0} /></span>
                <span className="row-end">
                  <span className="num strong">{quote ? money(quote.price, 2) : "—"}</span>
                  <span className={`num small ${change >= 0 ? "up" : "down"}`}>{signedPct(change)}</span>
                </span>
              </Link>
            );
          })}
        </div>
      ) : (
        <p className="muted">Add a ticker to follow it here. The brief mentions it when a story does.</p>
      )}
      {world.watch.length ? (
        <details className="panel panel-details">
          <summary>Edit list</summary>
          <div className="chips" style={{ marginTop: 6 }}>
            {world.watch.map((ticker) => (
              <form key={ticker} action={removeWatch}>
                <input type="hidden" name="ticker" value={ticker} />
                <button type="submit" className="tchip remove" aria-label={`Remove ${ticker} from watchlist`}>{ticker} <X size={14} aria-hidden="true" /></button>
              </form>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}
