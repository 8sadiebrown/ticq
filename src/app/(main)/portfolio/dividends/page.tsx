import { Suspense } from "react";
import { after } from "next/server";
import { projectAnnualIncome } from "@/lib/engine/portfolio";
import { money } from "@/lib/format";
import { pageWorld } from "@/lib/page-world";
import { readFundamentals, refreshFundamentals } from "@/lib/fundamentals";

export const metadata = { title: "Dividends" };

export default function Page({ searchParams }: { searchParams: Promise<{ book?: string }> }) {
  return <Suspense fallback={<p className="muted">Loading dividends…</p>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: Promise<{ book?: string }> }) {
  const world = await pageWorld((await searchParams).book);
  const fundamentals = await readFundamentals();
  after(() => refreshFundamentals(12).catch(() => undefined));
  const annual: Record<string, number> = {};
  const unknown: string[] = [];
  for (const position of world.positions) {
    const dps = fundamentals[position.ticker]?.annualDps;
    if (dps === undefined) unknown.push(position.ticker);
    else annual[position.ticker] = dps ?? 0;
  }
  const income = projectAnnualIncome(world.positions.filter((position) => position.ticker in annual), annual);
  const total = income.reduce((sum, row) => sum + row.income, 0);
  return (
    <div className="grid">
      <header>
        <p className="kicker">Dividends</p>
        <h1>{money(total)} a year, illustrated</h1>
        <p className="muted">{world.label}. Illustration: shares you hold times the last 12 months of dividends per share (Finnhub company financials). Dividends can be cut or raised, so treat it as a description, not a promise. Ex-dividend and pay dates are not shown because there is no free source for them.</p>
        {unknown.length ? <p className="faint small">Still loading dividend data for {unknown.join(", ")}.</p> : null}
      </header>
      <table>
        <thead><tr><th>Ticker</th><th>Shares</th><th>Dividend per share, past year</th><th>Illustrated annual</th></tr></thead>
        <tbody>
          {income.map((row) => (
            <tr key={row.ticker}>
              <td>{row.ticker}</td>
              <td className="num">{world.positions.find((position) => position.ticker === row.ticker)?.shares}</td>
              <td className="num">{annual[row.ticker] ? money(annual[row.ticker], 2) : "No dividend"}</td>
              <td className="num">{money(row.income, 2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
