import { Suspense } from "react";
import { Disclosure, ViewSwitch } from "@/components/client";
import { pageWorld } from "@/lib/page-world";
import { signedPct } from "@/lib/format";

export const metadata = { title: "Insights" };

export default function Page({ searchParams }: { searchParams: Promise<{ book?: string }> }) {
  return <Suspense fallback={<p className="muted">Loading insights…</p>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: Promise<{ book?: string }> }) {
  const world = await pageWorld((await searchParams).book);
  return (
    <div className="grid">
      <header>
        <p className="kicker">Insights</p>
        <h1>What the mix looks like</h1>
        <p className="muted">{world.label}. Educational descriptions of concentration, gaps versus targets you set, and the sample path. Not instructions to trade.</p>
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
      <p className="muted">Sample volatility {(world.risk.vol * 100).toFixed(0)}% annualized. Worst peak-to-trough {(world.risk.dd * 100).toFixed(1)}%. Beta versus the sample benchmark {world.risk.beta.toFixed(2)}.</p>
    </div>
  );
}
