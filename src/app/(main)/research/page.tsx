import { Suspense } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { pageWorld } from "@/lib/page-world";
import { searchSec, secBlocked } from "@/lib/sec";
import { validSymbol } from "@/lib/engine/series";

export const metadata = { title: "Research a stock" };

type Query = { q?: string };

export default function Page({ searchParams }: { searchParams: Promise<Query> }) {
  return <Suspense fallback={<div className="grid"><div className="skeleton h" /><div className="skeleton block" /></div>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const world = await pageWorld();
  const q = (query.q ?? "").trim().slice(0, 60);
  const results = q ? await searchSec(q, 15).catch(() => []) : [];
  const blocked = q && !results.length ? await secBlocked() : null;
  const asTicker = q.toUpperCase();
  const yours = [...new Set([...world.holdings.map((holding) => holding.ticker), ...world.watch])].slice(0, 12);
  return (
    <div className="grid page">
      <header className="page-head">
        <h1>Research a stock</h1>
        <p className="muted">Look up any US-listed company: what it does, its numbers from SEC filings, the risks it names, and recent news.</p>
      </header>
      <form className="add-row" action="/research" role="search">
        <input name="q" defaultValue={q} placeholder="Ticker or company, like AAPL or Costco" aria-label="Ticker or company name" autoCapitalize="characters" autoCorrect="off" autoFocus={!q} />
        <button className="btn" type="submit" aria-label="Search"><Search size={18} aria-hidden="true" /></button>
      </form>
      {q ? (
        results.length ? (
          <div className="list">
            {results.map((entry) => (
              <Link key={`${entry.cik}-${entry.ticker}`} className="list-row link-row" href={`/research/${encodeURIComponent(entry.ticker.replace(/-/g, "."))}`}>
                <span style={{ minWidth: 0 }}>
                  <span className="row-title"><span className="ticker">{entry.ticker.replace(/-/g, ".")}</span> <span className="faint small">{entry.name}</span></span>
                </span>
                <span className="chev" aria-hidden="true">›</span>
              </Link>
            ))}
          </div>
        ) : (
          <div className="panel">
            <p>{blocked ? "Company search is unavailable right now because SEC isn't answering our requests." : `No US-listed company matches “${q}”.`}</p>
            {validSymbol(asTicker) ? <p><Link href={`/research/${encodeURIComponent(asTicker)}`}>Open {asTicker} anyway ›</Link></p> : null}
          </div>
        )
      ) : (
        <>
          {yours.length ? (
            <section className="grid" aria-labelledby="yours">
              <h2 id="yours" className="small faint">Your stocks</h2>
              <div className="row">
                {yours.map((ticker) => <Link key={ticker} className="pill" href={`/research/${ticker}`}>{ticker}</Link>)}
              </div>
            </section>
          ) : null}
          <section className="panel">
            <h2>What you&apos;ll find</h2>
            <ul className="plain-list">
              <li><strong>Overview:</strong> what the company does, its price and a real chart.</li>
              <li><strong>Before you invest:</strong> a checklist filled in with the company&apos;s own numbers.</li>
              <li><strong>Key financials:</strong> five years of revenue, profit, cash flow and debt from its SEC filings, each explained.</li>
              <li><strong>Filings:</strong> the latest annual and quarterly reports, summarized in plain English, with links to the originals.</li>
              <li><strong>News:</strong> the last 30 days of coverage.</li>
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
