import { Suspense } from "react";
import { after } from "next/server";
import Link from "next/link";
import { screenStocks } from "@/lib/engine/market";
import { compact, signedPct } from "@/lib/format";
import { pageWorld } from "@/lib/page-world";
import { loadUniverseMoves } from "@/lib/board";
import { readFundamentals, refreshFundamentals, UNIVERSE } from "@/lib/fundamentals";

export const metadata = { title: "Screener" };

export default function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  return <Suspense fallback={<p className="muted">Loading screener…</p>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = await searchParams;
  const world = await pageWorld();
  const [fundamentals, moves] = await Promise.all([readFundamentals(), loadUniverseMoves().catch(() => ({}) as Record<string, number>)]);
  const missing = UNIVERSE.filter((ticker) => !fundamentals[ticker]).length;
  // Fundamentals refresh in the background, a few at a time, at most once a day per company.
  after(() => refreshFundamentals(12).catch(() => undefined));
  const rows = screenStocks(
    world.universe.map((company) => ({
      ticker: company.ticker,
      name: company.name,
      sector: company.sector,
      marketCap: fundamentals[company.ticker]?.marketCap ?? null,
      pe: fundamentals[company.ticker]?.pe ?? null,
      dividendYield: fundamentals[company.ticker]?.dividendYield ?? null,
      changePct: company.changePct ?? moves[company.ticker] ?? null,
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
        <p className="muted">Filter {UNIVERSE.length} well-known U.S. companies by sector, P/E, and dividend yield. Market cap, P/E and yield are from Finnhub&apos;s company financials (refreshed daily); the day move is a live quote.</p>
        {missing ? <p className="faint small">Still loading fundamentals for {missing} of {UNIVERSE.length} companies. Refresh in a minute.</p> : null}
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
              <td className="num">{row.marketCap ? compact(row.marketCap) : "—"}</td>
              <td className="num">{row.pe ? row.pe.toFixed(1) : "—"}</td>
              <td className="num">{row.dividendYield === null ? "—" : `${(row.dividendYield * 100).toFixed(1)}%`}</td>
              <td className={(row.changePct ?? 0) >= 0 ? "up num" : "down num"}>{row.changePct === null ? "—" : signedPct(row.changePct)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
