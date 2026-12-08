import { Suspense } from "react";
import { signedPct } from "@/lib/format";
import { pageWorld } from "@/lib/page-world";

export const metadata = { title: "Track record" };

export default function Page() {
  return <Suspense fallback={<p className="muted">Loading track record…</p>}><Body /></Suspense>;
}

async function Body() {
  const world = await pageWorld();
  const day = world.record.day;
  const week = world.record.week;
  return (
    <div className="grid">
      <header>
        <p className="kicker">Track record</p>
        <h1>Did the direction show up later?</h1>
        <p className="muted">A hit means the called direction matched the later return. Tiny moves are not scored. Mixed calls count only when the later move stayed small. This is a scoreboard, not a promise.</p>
      </header>
      <section className="grid cards">
        <article className="card"><p className="faint">1-day accuracy</p><p className="num" style={{ fontSize: 32 }}>{day.accuracy === null ? "—" : `${Math.round(day.accuracy * 100)}%`}</p><p>{day.hits} of {day.scored}</p></article>
        <article className="card"><p className="faint">1-week accuracy</p><p className="num" style={{ fontSize: 32 }}>{week.accuracy === null ? "—" : `${Math.round(week.accuracy * 100)}%`}</p><p>{week.hits} of {week.scored}</p></article>
      </section>
      <table>
        <thead><tr><th>Date</th><th>Ticker</th><th>Call</th><th>Story</th><th>1 day</th><th>1 week</th></tr></thead>
        <tbody>
          {world.predictions.map((row) => (
            <tr key={row.madeOn + row.ticker + row.story}>
              <td>{row.madeOn}</td>
              <td>{row.ticker}</td>
              <td>{row.direction}</td>
              <td>{row.story}</td>
              <td className="num">{row.return1d === null ? "—" : signedPct(row.return1d)}</td>
              <td className="num">{row.return1w === null ? "—" : signedPct(row.return1w)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
