import { Suspense } from "react";
import { projectAnnualIncome } from "@/lib/engine/portfolio";
import { money } from "@/lib/format";
import { pageWorld } from "@/lib/page-world";

export const metadata = { title: "Dividends" };

export default function Page({ searchParams }: { searchParams: Promise<{ book?: string }> }) {
  return <Suspense fallback={<p className="muted">Loading dividends…</p>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: Promise<{ book?: string }> }) {
  const world = await pageWorld((await searchParams).book);
  const annual: Record<string, number> = {};
  for (const company of Object.values(world.companies)) annual[company.ticker] = company.annualDps;
  const income = projectAnnualIncome(world.positions, annual);
  const total = income.reduce((sum, row) => sum + row.income, 0);
  const upcoming = world.dividends.filter((row) => world.positions.some((position) => position.ticker === row.ticker));
  return (
    <div className="grid">
      <header>
        <p className="kicker">Dividends</p>
        <h1>{money(total)} a year, illustrated</h1>
        <p className="muted">{world.label}. Practice cash is credited on pay dates in the simulator. Real holdings show the same income math without pretending a broker deposit arrived.</p>
      </header>
      <table>
        <thead><tr><th>Ticker</th><th>Ex date</th><th>Pay date</th><th>Per share</th><th>Illustrated annual</th></tr></thead>
        <tbody>
          {upcoming.map((row) => (
            <tr key={row.ticker + row.exDate}>
              <td>{row.ticker}</td>
              <td>{row.exDate}</td>
              <td>{row.payDate}</td>
              <td className="num">{money(row.cashPerShare, 2)}</td>
              <td className="num">{money(income.find((item) => item.ticker === row.ticker)?.income ?? 0, 2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
