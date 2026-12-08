import { Suspense } from "react";
import Link from "next/link";
import { CandleChart, Disclosure } from "@/components/client";
import { macd, rsi, sma } from "@/lib/engine/market";
import { chartCloseLine } from "@/lib/format";
import { pageWorld } from "@/lib/page-world";

export const metadata = { title: "Charts" };

export default function Page({ searchParams }: { searchParams: Promise<{ ticker?: string; compare?: string }> }) {
  return <Suspense fallback={<p className="muted">Loading charts…</p>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: Promise<{ ticker?: string; compare?: string }> }) {
  const query = await searchParams;
  const world = await pageWorld();
  const ticker = (query.ticker || world.holdings[0]?.ticker || "AAPL").toUpperCase();
  const compare = (query.compare || "").toUpperCase();
  const bars = world.candles[ticker] ?? [];
  const closes = bars.map((bar) => bar.close);
  const average = sma(closes, 20);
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
        <p className="muted">{world.companies[ticker]?.plain}</p>
        <p className="faint">The last trade can be live from Finnhub. These candles stay on sample history: the free plan does not include the candle endpoint.</p>
        <div className="row">
          {world.holdings.map((holding) => (
            <Link key={holding.ticker} className={holding.ticker === ticker ? "btn" : "pill"} href={`/charts?ticker=${holding.ticker}${compare ? `&compare=${compare}` : ""}`}>{holding.ticker}</Link>
          ))}
        </div>
      </header>
      <section className="panel">
        <Disclosure
          takeaway={chartCloseLine(ticker, { sampleClose: bars.at(-1)?.close, livePrice: quote?.live ? quote.price : null })}
          meansForYou="A chart describes the recent path. It does not say what happens next, and it is not a reason by itself to trade."
          label="See indicators"
        >
          <p>RSI (14) is {lastRsi === undefined || lastRsi === null ? "not ready" : lastRsi.toFixed(1)}. MACD line is {lastMacd === undefined || lastMacd === null ? "not ready" : lastMacd.toFixed(2)}. RSI compares recent up days with down days. MACD is the gap between a faster and a slower average.</p>
        </Disclosure>
        <CandleChart bars={bars} ma={average} />
      </section>
      {compare && world.candles[compare] ? (
        <section className="panel">
          <h2>Compared with {compare}</h2>
          <CandleChart bars={world.candles[compare]} />
        </section>
      ) : (
        <form className="row" action="/charts">
          <input type="hidden" name="ticker" value={ticker} />
          <label className="field">Compare<input name="compare" placeholder="MSFT" /></label>
          <button className="btn" type="submit">Compare</button>
        </form>
      )}
    </div>
  );
}
