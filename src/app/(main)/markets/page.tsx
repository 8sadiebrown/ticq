import { Suspense } from "react";
import { Why } from "@/components/why";
import { explainMarketMove } from "@/lib/engine/explain";
import { pageWorld } from "@/lib/page-world";
import { signedPct } from "@/lib/format";

export const metadata = { title: "Markets" };

export default function Page() {
  return <Suspense fallback={<p className="muted">Loading markets…</p>}><Body /></Suspense>;
}

async function Body() {
  const world = await pageWorld();
  const groups = ["Indexes", "Futures", "Yields", "FX", "Commodities", "Crypto"];
  return (
    <div className="grid">
      <header>
        <p className="kicker">Markets</p>
        <h1>Snapshot</h1>
        <p className="muted">Sample levels. A Finnhub free key does not include these index, futures, yield, FX, commodity, or crypto feeds, so this board stays sample data.</p>
      </header>
      {groups.map((group) => (
        <section key={group}>
          <h2>{group}</h2>
          <div className="grid cards">
            {world.markets.filter((item) => item.group === group).map((item) => (
              <article key={item.symbol} className="card">
                <p className="faint">{item.name}</p>
                <p className="num" style={{ fontSize: 26 }}>{item.price.toLocaleString()}</p>
                <p className={item.changePct >= 0 ? "up" : "down"}>{signedPct(item.changePct)}</p>
                <Why {...explainMarketMove(group, item.name, item.changePct)} />
              </article>
            ))}
          </div>
        </section>
      ))}
      <section>
        <h2>Sectors</h2>
        <div className="heat">
          {world.sectors.map((sector) => {
            const hot = Math.min(0.85, Math.abs(sector.changePct) * 18);
            const color = sector.changePct >= 0 ? `rgba(14,122,72,${0.25 + hot})` : `rgba(180,35,60,${0.25 + hot})`;
            return (
              <div key={sector.name} style={{ background: color }} aria-label={`${sector.name} ${signedPct(sector.changePct)}`}>
                <strong>{sector.name}</strong>
                <div className="num">{signedPct(sector.changePct)}</div>
                <Why {...explainMarketMove("Sectors", sector.name, sector.changePct)} />
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
