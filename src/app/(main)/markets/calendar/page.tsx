import { Suspense } from "react";
import { Why } from "@/components/why";
import { explainCalendarItem } from "@/lib/engine/explain";
import { pageWorld } from "@/lib/page-world";

export const metadata = { title: "Calendar" };

export default function Page() {
  return <Suspense fallback={<p className="muted">Loading calendar…</p>}><Body /></Suspense>;
}

async function Body() {
  const world = await pageWorld();
  const high = world.calendar.filter((event) => event.importance === "high");
  return (
    <div className="grid">
      <header>
        <p className="kicker">This week</p>
        <h1>Market movers</h1>
        <p className="muted">Sample calendar, including prior and consensus. The free Finnhub plan does not supply this economic calendar, so it stays labeled sample data.</p>
      </header>
      <section className="panel">
        <h2>This week&apos;s market movers</h2>
        {high.map((event) => (
          <div key={event.title}>
            <p><strong>{event.title}</strong> · {event.why}</p>
            <Why {...explainCalendarItem(event.title, event.category)} />
          </div>
        ))}
      </section>
      <table>
        <thead><tr><th>When</th><th>Event</th><th>Prior</th><th>Consensus</th><th>Actual</th></tr></thead>
        <tbody>
          {world.calendar.map((event) => (
            <tr key={event.title}>
              <td>{event.startsAt.slice(0, 10)}<div className="faint">{event.region}</div></td>
              <td><strong>{event.title}</strong><div className="faint">{event.why}</div><Why {...explainCalendarItem(event.title, event.category)} /><span className="badge">{event.importance}</span></td>
              <td className="num">{event.previous ?? "—"}</td>
              <td className="num">{event.consensus ?? "—"}</td>
              <td className="num">{event.actual ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
