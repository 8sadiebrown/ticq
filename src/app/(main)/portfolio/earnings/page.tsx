import { Suspense } from "react";
import { pageWorld } from "@/lib/page-world";

export const metadata = { title: "Earnings" };

export default function Page() {
  return <Suspense fallback={<p className="muted">Loading earnings…</p>}><Body /></Suspense>;
}

async function Body() {
  const world = await pageWorld();
  const tickers = new Set([...world.holdings.map((holding) => holding.ticker), ...world.watch]);
  const rows = world.earnings.filter((event) => tickers.has(event.ticker)).sort((a, b) => a.when.localeCompare(b.when));
  return (
    <div className="grid">
      <header>
        <p className="kicker">Earnings calendar</p>
        <h1>Reports on your names</h1>
        <p className="muted">When the companies you hold or watch report, with the analyst EPS estimate when one is published. Earnings per share (EPS) is profit divided by shares. Source: Finnhub earnings calendar, for the next few weeks.</p>
      </header>
      {rows.length === 0 ? <p className="muted">None of your holdings or watchlist names report in the next few weeks, or the calendar is unavailable right now.</p> : null}
      {rows.map((event) => (
        <article key={event.ticker + event.when} className="panel">
          <p className="badge">{event.status === "upcoming" ? "Upcoming" : event.status === "beat" ? "Reported · beat estimate" : "Reported · below estimate"}</p>
          <h2>{event.ticker} · {event.when}</h2>
          <p>Estimate {event.epsEstimate ?? "not published"} · Actual {event.epsActual ?? "not out yet"}</p>
        </article>
      ))}
    </div>
  );
}
