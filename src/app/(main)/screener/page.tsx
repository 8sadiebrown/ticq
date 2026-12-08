import { Suspense } from "react";
import Link from "next/link";
import { screenStocks } from "@/lib/engine/market";
import { compact, signedPct } from "@/lib/format";
import { pageWorld } from "@/lib/page-world";

export const metadata = { title: "Screener" };

export default function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  return <Suspense fallback={<p className="muted">Loading screener…</p>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  const world = await pageWorld();
  const rows = screenStocks(
    world.universe.map((company) => ({
      ticker: company.ticker,
      name: company.name,
      sector: company.sector,
      marketCap: company.marketCap,
      pe: company.pe,
      dividendYield: company.dividendYield,
      changePct: company.changePct,
    })),
    {
      sector: query.sector || undefined,
      maxPe: query.maxPe ? Number(query.maxPe) : undefined,
      minYield: query.minYield ? Number(query.minYield) : undefined,
      query: query.q,
    },
  );
  const sectors = [...new Set(world.universe.map((company) => company.sector))];
  return (
    <div className="grid">
      <header>
        <p className="kicker">Screener</p>
        <h1>Find a company</h1>
        <p className="muted">Filter the sample universe by sector, P/E, and dividend yield. Figures are demo fundamentals.</p>
      </header>
      <form className="row" action="/screener">
        <label className="field">Search<input name="q" defaultValue={query.q ?? ""} /></label>
        <label className="field">Sector
          <select name="sector" defaultValue={query.sector ?? ""}>
            <option value="">Any</option>
            {sectors.map((sector) => <option key={sector}>{sector}</option>)}
          </select>
        </label>
        <label className="field">Max P/E<input name="maxPe" defaultValue={query.maxPe ?? ""} /></label>
        <label className="field">Min yield<input name="minYield" placeholder="0.02" defaultValue={query.minYield ?? ""} /></label>
        <button className="btn" type="submit">Screen</button>
      </form>
      <table>
        <thead><tr><th>Company</th><th>Sector</th><th>Cap</th><th>P/E</th><th>Yield</th><th>Day</th></tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.ticker}>
              <td><Link className="watch-link" href={`/watchlist/${row.ticker}`}><strong>{row.ticker}</strong> {row.name}</Link></td>
              <td>{row.sector}</td>
              <td className="num">{compact(row.marketCap)}</td>
              <td className="num">{row.pe ?? "—"}</td>
              <td className="num">{(row.dividendYield * 100).toFixed(1)}%</td>
              <td className={row.changePct >= 0 ? "up num" : "down num"}>{signedPct(row.changePct)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
