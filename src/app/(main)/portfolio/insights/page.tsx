import { Suspense } from "react";
import { after } from "next/server";
import { warmDaily } from "@/lib/twelvedata";
import { Disclosure, ViewSwitch } from "@/components/client";
import { pageWorld } from "@/lib/page-world";
import { signedPct } from "@/lib/format";

export const metadata = { title: "Insights" };

export default function Page({ searchParams }: { searchParams: Promise<{ book?: string }> }) {
  return <Suspense fallback={<p className="muted">Loading insights…</p>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: Promise<{ book?: string }> }) {
  const world = await pageWorld((await searchParams).book);
  // Daily price history is stored once per ticker and refreshed in the background within the shared data budget.
  after(() => warmDaily([...world.positions.map((position) => position.ticker), "SPY"], 3).catch(() => undefined));
  const risk = world.risk;
  return (
    <div className="grid">
      <header>
        <p className="kicker">Insights</p>
        <h1>What the mix looks like</h1>
        <p className="muted">{world.label}. Educational descriptions of concentration and gaps versus targets you set. Not instructions to trade.</p>
        {world.both ? <ViewSwitch view={world.view} /> : null}
      </header>
      <section className="grid cards">
        {world.slices.map((slice) => (
          <article key={slice.key} className="card"><p>{slice.key}</p><p className="num">{signedPct(slice.weight, 0)}</p></article>
        ))}
      </section>
      {world.insights.map((insight) => (
        <article key={insight.id} className="panel">
          <Disclosure takeaway={insight.takeaway} meansForYou={insight.meansForYou} label="See the arithmetic">
            <p>{insight.detail}</p>
          </Disclosure>
        </article>
      ))}
      {risk.ok ? (
        <section className="panel">
          <h2>Risk, from real prices</h2>
          <p className="muted">If you had held today&apos;s positions from {risk.stats.from} to {risk.stats.to} ({risk.stats.days} trading days): volatility {(risk.stats.vol * 100).toFixed(0)}% annualized, worst peak-to-trough drop {(risk.stats.maxDrawdown * 100).toFixed(1)}%, {risk.stats.beta === null ? "beta versus the S&P 500 (SPY) not available yet" : `beta ${risk.stats.beta.toFixed(2)} versus the S&P 500 (SPY)`}. Past prices only; this is a description, not a forecast. Prices: Twelve Data daily closes.</p>
        </section>
      ) : (
        <section className="panel">
          <h2>Risk</h2>
          <p className="muted">{risk.reason} Volatility, drawdown and beta appear once enough real price history is stored. It fills in over the next few visits.</p>
        </section>
      )}
    </div>
  );
}
