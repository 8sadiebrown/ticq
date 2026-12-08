import { Suspense } from "react";
import { pageWorld } from "@/lib/page-world";

export const metadata = { title: "Earnings" };

export default function Page() {
  return <Suspense fallback={<p className="muted">Loading earnings…</p>}><Body /></Suspense>;
}

async function Body() {
  const world = await pageWorld();
  const tickers = new Set([...world.holdings.map((holding) => holding.ticker), ...world.watch]);
  const rows = world.earnings.filter((event) => tickers.has(event.ticker));
  return (
    <div className="grid">
      <header>
        <p className="kicker">Earnings center</p>
        <h1>Reports on your names</h1>
        <p className="muted">Beat, miss, or still ahead. Call notes are sample summaries when no transcript provider is connected.</p>
      </header>
      {rows.map((event) => (
        <article key={event.ticker + event.when} className="panel">
          <p className="badge">{event.status === "unannounced" ? "Live" : event.live ? "Live" : "Sample"} · {event.status === "unannounced" ? "no date" : event.status}</p>
          <h2>{event.ticker} · {event.when || "No date announced"}</h2>
          <p>Estimate {event.epsEstimate ?? "n/a"} · Actual {event.epsActual ?? "not out"} · Guidance {event.guidance ?? "unchanged or unknown"}</p>
          <p className="means">{event.summary}</p>
        </article>
      ))}
    </div>
  );
}
