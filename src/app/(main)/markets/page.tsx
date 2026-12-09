import { Suspense } from "react";
import { after } from "next/server";
import { pageWorld } from "@/lib/page-world";
import { signedPct } from "@/lib/format";
import { getMacro, refreshMacro } from "@/lib/fred";
import { asOfLabel } from "@/lib/engine/macro";
import { loadBoard, refreshBoard } from "@/lib/board";
import type { BoardTile, FredTile } from "@/lib/engine/board";

export const metadata = { title: "Markets" };

export default function Page() {
  return <Suspense fallback={<div className="grid"><div className="skeleton h" /><div className="skeleton block" /></div>}><Body /></Suspense>;
}

function pointsLabel(change: number | null): string | null {
  if (change === null) return null;
  const rounded = Math.round(change * 100) / 100;
  if (rounded === 0) return "unchanged vs the prior reading";
  return `${rounded > 0 ? "up" : "down"} ${Math.abs(rounded).toFixed(2)} points vs the prior reading`;
}


function Tiles({ items, kind }: { items: BoardTile[]; kind: "fund" | "crypto" }) {
  return (
    <div className="list">
      {items.map((item) => (
        <div key={item.id} className="list-row">
          <span style={{ minWidth: 0, flex: 1 }}>
            <span className="row-title">{item.label}</span>
            <span className="row-sub">{item.note}</span>
          </span>
          <span className="row-end">
            {item.changePct === null || item.price === null ? (
              <span className="faint small">Unavailable</span>
            ) : (
              <>
                <span className={`num macro-value ${item.changePct >= 0 ? "up" : "down"}`}>{signedPct(item.changePct)}</span>
                <span className="num small faint">{kind === "crypto" ? `$${item.price.toLocaleString("en-US", { maximumFractionDigits: item.price < 10 ? 4 : 2 })}` : `$${item.price.toFixed(2)}`}</span>
              </>
            )}
          </span>
        </div>
      ))}
    </div>
  );
}

function DailyTiles({ items }: { items: FredTile[] }) {
  return (
    <div className="list">
      {items.map((item) => (
        <div key={item.id} className="list-row">
          <span style={{ minWidth: 0, flex: 1 }}>
            <span className="row-title">{item.label}</span>
            <span className="row-sub">{item.explain}</span>
            <span className="row-sub faint small">{item.unit} · as of {asOfLabel(item.asOf, "daily")} · FRED</span>
          </span>
          <span className="row-end">
            <span className="num macro-value">{item.display}</span>
            {item.changePct === null ? null : <span className={`num small ${item.changePct >= 0 ? "up" : "down"}`}>{signedPct(item.changePct)}</span>}
          </span>
        </div>
      ))}
    </div>
  );
}

async function Body() {
  const world = await pageWorld();
  const macro = await getMacro();
  const { board, stale } = await loadBoard();
  after(() => Promise.all([refreshMacro().catch(() => undefined), stale ? refreshBoard().catch(() => undefined) : undefined]));
  return (
    <div className="grid page">
      <header className="page-head">
        <h1>Markets</h1>
      </header>

      <div className="markets-cols">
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

      <section className="grid" aria-labelledby="g-sectors">
        <h2 id="g-sectors">Sectors</h2>
        {board.sectors.some((tile) => tile.changePct !== null) ? (
          <div className="sector-grid">
            {[...board.sectors].filter((tile) => tile.changePct !== null).sort((a, b) => (b.changePct ?? 0) - (a.changePct ?? 0)).map((tile) => (
              <div key={tile.id} className={`sector ${(tile.changePct ?? 0) >= 0 ? "pos" : "neg"}`}>
                <span className="small">{tile.label}</span>
                <strong className="num">{signedPct(tile.changePct ?? 0)}</strong>
              </div>
            ))}
          </div>
        ) : <p className="muted">Sector moves are unavailable right now.</p>}
        <p className="faint small">Each sector is shown through the SPDR sector fund that tracks it (for example Tech via XLK). Live quotes from Finnhub, which can be delayed.</p>
      </section>

      <section className="grid" aria-labelledby="g-intl">
        <h2 id="g-intl">International markets</h2>
        <Tiles items={board.international} kind="fund" />
        <p className="faint small">Ticq shows a U.S.-listed fund that tracks each market, so these moves reflect the fund&apos;s trading in New York, not the foreign exchange&apos;s own index level or hours.</p>
      </section>

      <section className="grid" aria-labelledby="g-commodities">
        <h2 id="g-commodities">Commodities and the dollar</h2>
        <Tiles items={board.commodities} kind="fund" />
        {board.commodityDaily.length || board.dollar.length ? <DailyTiles items={[...board.commodityDaily, ...board.dollar]} /> : null}
        <p className="faint small">Funds are live quotes from Finnhub. Oil prices and the dollar index below them are official daily readings from FRED (U.S. Energy Information Administration and Federal Reserve), so they run a few days behind and show their date. There is no free real source for futures prices, so Ticq does not show them.</p>
      </section>

      <section className="grid" aria-labelledby="g-fx">
        <h2 id="g-fx">Currencies</h2>
        {board.fx.length ? <DailyTiles items={board.fx} /> : <p className="muted">Currency readings are unavailable right now.</p>}
        <p className="faint small">Daily noon buying rates in New York from the Federal Reserve (H.10), via FRED. They update once a day with a lag, so each shows its date. They are not live intraday prices.</p>
      </section>

      <section className="grid" aria-labelledby="g-crypto">
        <h2 id="g-crypto">Crypto</h2>
        <Tiles items={board.crypto} kind="crypto" />
        <p className="faint small">Live crypto quotes from Finnhub (Binance market data), which trade around the clock. Crypto is volatile and Ticq shows it for information only.</p>
      </section>
      </div>
    </div>
  );
}
