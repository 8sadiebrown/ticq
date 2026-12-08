import { Suspense } from "react";
import Link from "next/link";
import { Disclosure } from "@/components/client";
import { StockChart } from "@/components/price-chart";
import { macd, rsi } from "@/lib/engine/market";
import { parseRange, seriesFor, validSymbol, type Range } from "@/lib/engine/series";
import { chartCloseLine } from "@/lib/format";
import { pageWorld } from "@/lib/page-world";
import { getSeries } from "@/lib/twelvedata";

export const metadata = { title: "Charts" };

type Query = { ticker?: string; compare?: string; range?: string };

export default function Page({ searchParams }: { searchParams: Promise<Query> }) {
  return <Suspense fallback={<p className="muted">Loading charts…</p>}><Body searchParams={searchParams} /></Suspense>;
}

function clean(value: string | undefined): string {
  const upper = (value ?? "").trim().toUpperCase();
  return validSymbol(upper) ? upper : "";
}

async function Body({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const world = await pageWorld();
  const ticker = clean(query.ticker) || world.holdings[0]?.ticker || "AAPL";
  const compare = clean(query.compare);
  const range = parseRange(query.range);
  const href = (next: Range) => `/charts?ticker=${ticker}${compare ? `&compare=${compare}` : ""}&range=${next}`;
  // Indicators use the daily history: fetched on daily ranges, otherwise only if it is already stored.
  const daily = await getSeries(ticker, "daily", { fetch: seriesFor(range) === "daily" });
  const closes = daily.bars.map((bar) => bar.close);
  const strength = rsi(closes);
  const momentum = macd(closes);
  const lastRsi = [...strength].reverse().find((value) => value !== null);
  const lastMacd = [...momentum.macd].reverse().find((value) => value !== null);
  const quote = world.quotes[ticker];
  return (
    <div className="grid">
      <header>
        <p className="kicker">Charts</p>
        <h1>{ticker}</h1>
        <p className="muted">{world.companies[ticker]?.plain} <Link href={`/research/${ticker}`}>Research {ticker} ›</Link></p>
        <div className="row">
          {world.holdings.map((holding) => (
            <Link key={holding.ticker} className={holding.ticker === ticker ? "btn" : "pill"} href={`/charts?ticker=${holding.ticker}&range=${range}${compare ? `&compare=${compare}` : ""}`}>{holding.ticker}</Link>
          ))}
        </div>
        <form className="row" action="/charts" style={{ marginTop: 8 }}>
          <input type="hidden" name="range" value={range} />
          <label className="field">Another ticker<input name="ticker" placeholder="MSFT" autoCapitalize="characters" autoCorrect="off" /></label>
          <button className="btn" type="submit">Show</button>
        </form>
      </header>
      <section className="panel">
        {closes.length ? (
          <Disclosure
            takeaway={chartCloseLine(ticker, { lastClose: closes.at(-1), livePrice: quote?.live ? quote.price : null })}
            meansForYou="A chart describes the recent path. It does not say what happens next, and it is not a reason by itself to trade."
            label="See indicators"
          >
            <p>RSI (14) is {lastRsi === undefined || lastRsi === null ? "not ready" : lastRsi.toFixed(1)}. MACD line is {lastMacd === undefined || lastMacd === null ? "not ready" : lastMacd.toFixed(2)}. Both are worked out from daily closes. RSI compares recent up days with down days. MACD is the gap between a faster and a slower average.</p>
          </Disclosure>
        ) : null}
        <StockChart ticker={ticker} range={range} href={href} name={world.companies[ticker]?.name} />
      </section>
      {compare ? (
        <section className="panel">
          <h2>Compared with {compare}</h2>
          <StockChart ticker={compare} range={range} href={(next) => `/charts?ticker=${ticker}&compare=${compare}&range=${next}`} />
          <p className="small"><Link href={`/charts?ticker=${ticker}&range=${range}`}>Clear comparison</Link></p>
        </section>
      ) : (
        <form className="row" action="/charts">
          <input type="hidden" name="ticker" value={ticker} />
          <input type="hidden" name="range" value={range} />
          <label className="field">Compare<input name="compare" placeholder="MSFT" autoCapitalize="characters" autoCorrect="off" /></label>
          <button className="btn" type="submit">Compare</button>
        </form>
      )}
    </div>
  );
}
