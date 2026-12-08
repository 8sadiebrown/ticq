import { Suspense } from "react";
import { pageWorld } from "@/lib/page-world";
import { signedPct } from "@/lib/format";

export const metadata = { title: "Markets" };

export default function Page() {
  return <Suspense fallback={<div className="grid"><div className="skeleton h" /><div className="skeleton block" /></div>}><Body /></Suspense>;
}

async function Body() {
  const world = await pageWorld();
  const groups = ["Indexes", "Futures", "Yields", "FX", "Commodities", "Crypto"];
  return (
    <div className="grid page">
      <header className="page-head">
        <h1>Markets</h1>
      </header>
      {groups.map((group) => {
        const items = world.markets.filter((item) => item.group === group);
        if (!items.length) return null;
        return (
          <section key={group} className="grid" aria-labelledby={`g-${group}`}>
            <h2 id={`g-${group}`}>{group}</h2>
            <div className="list">
              {items.map((item) => (
                <div key={item.symbol} className="list-row">
                  <span className="row-title">{item.name}</span>
                  <span className="row-end">
                    <span className="num strong">{item.price.toLocaleString("en-US", { maximumFractionDigits: 2 })}</span>
                    <span className={`num small ${item.changePct >= 0 ? "up" : "down"}`}>{signedPct(item.changePct)}</span>
                  </span>
                </div>
              ))}
            </div>
          </section>
        );
      })}
      <section className="grid" aria-labelledby="g-sectors">
        <h2 id="g-sectors">Sectors</h2>
        <div className="sector-grid">
          {[...world.sectors].sort((a, b) => b.changePct - a.changePct).map((sector) => (
            <div key={sector.name} className={`sector ${sector.changePct >= 0 ? "pos" : "neg"}`}>
              <span className="small">{sector.name}</span>
              <strong className="num">{signedPct(sector.changePct)}</strong>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
