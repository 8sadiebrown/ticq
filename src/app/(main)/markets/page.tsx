import { Suspense } from "react";
import { after } from "next/server";
import { pageWorld } from "@/lib/page-world";
import { signedPct } from "@/lib/format";
import { getMacro, refreshMacro } from "@/lib/fred";
import { asOfLabel } from "@/lib/engine/macro";

export const metadata = { title: "Markets" };

export default function Page() {
  return <Suspense fallback={<div className="grid"><div className="skeleton h" /><div className="skeleton block" /></div>}><Body /></Suspense>;
}

const SAMPLE_GROUPS: [string, string][] = [
  ["Indexes", "Other indexes"],
  ["Futures", "Futures"],
  ["FX", "Currencies"],
  ["Commodities", "Commodities"],
  ["Crypto", "Crypto"],
];

function pointsLabel(change: number | null): string | null {
  if (change === null) return null;
  const rounded = Math.round(change * 100) / 100;
  if (rounded === 0) return "unchanged vs the prior reading";
  return `${rounded > 0 ? "up" : "down"} ${Math.abs(rounded).toFixed(2)} points vs the prior reading`;
}

async function Body() {
  const world = await pageWorld();
  const macro = await getMacro();
  after(() => refreshMacro().catch(() => undefined));
  return (
    <div className="grid page">
      <header className="page-head">
        <h1>Markets</h1>
      </header>

      <section className="grid" aria-labelledby="g-indexes">
        <h2 id="g-indexes">US stock indexes</h2>
        <div className="list">
          {world.indexes.map((item) => (
            <div key={item.id} className="list-row">
              <span style={{ minWidth: 0, flex: 1 }}>
                <span className="row-title">{item.name}</span>
                <span className="row-sub">via {item.fund}, a fund that tracks it</span>
              </span>
              <span className="row-end">
                {item.changePct === null ? (
                  <span className="faint small">Unavailable</span>
                ) : (
                  <>
                    <span className={`num macro-value ${item.changePct >= 0 ? "up" : "down"}`}>{signedPct(item.changePct)}</span>
                    <span className="num small faint">{item.fund} ${item.price?.toFixed(2)}</span>
                  </>
                )}
              </span>
            </div>
          ))}
        </div>
        <p className="faint small">Ticq shows a fund that tracks each index, so today&apos;s % move matches the index closely but the price is the fund&apos;s, not the index level. Live quotes from Finnhub, which can be delayed.</p>
      </section>

      <section className="grid" aria-labelledby="g-economy">
        <h2 id="g-economy">The economy</h2>
        {macro?.items.length ? (
          <>
            <div className="list macro-list">
              {macro.items.map((item) => (
                <div key={item.id} className="macro-row">
                  <div className="macro-head">
                    <span className="row-title">{item.label}</span>
                    <span className="num macro-value">{item.value.toFixed(2)}%</span>
                  </div>
                  <span className="row-sub">{item.explain}</span>
                  <span className="row-sub faint small">
                    As of {asOfLabel(item.asOf, item.cadence)}{pointsLabel(item.change) ? ` · ${pointsLabel(item.change)}` : ""} · {item.source}, updated {item.cadence}
                  </span>
                </div>
              ))}
            </div>
            <p className="faint small">Data from FRED®, the St. Louis Fed&apos;s economic database. Ticq uses the FRED API but is not endorsed or certified by the Federal Reserve Bank of St. Louis. Official figures arrive on their own schedule, so the dates differ.</p>
          </>
        ) : (
          <p className="muted">Economy readings are unavailable right now.</p>
        )}
      </section>

      <section className="grid" aria-labelledby="g-sample">
        <h2 id="g-sample">Still sample data</h2>
        <p className="muted small">These figures are illustrations, not live prices.</p>
        {SAMPLE_GROUPS.map(([group, title]) => {
          const items = world.markets.filter((item) => item.group === group);
          if (!items.length) return null;
          return (
            <div key={group} className="grid">
              <h3 className="small faint">{title} <span className="badge">Sample</span></h3>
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
            </div>
          );
        })}
        <div className="grid">
          <h3 className="small faint">Sectors <span className="badge">Sample</span></h3>
          <div className="sector-grid">
            {[...world.sectors].sort((a, b) => b.changePct - a.changePct).map((sector) => (
              <div key={sector.name} className={`sector ${sector.changePct >= 0 ? "pos" : "neg"}`}>
                <span className="small">{sector.name}</span>
                <strong className="num">{signedPct(sector.changePct)}</strong>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
