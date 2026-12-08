import { Suspense } from "react";
import { after, connection } from "next/server";
import { calendarStale, loadCalendar, refreshBoard } from "@/lib/board";
import { FOMC_SOURCE } from "@/lib/engine/board";

export const metadata = { title: "Calendar" };

export default function Page() {
  return <Suspense fallback={<p className="muted">Loading calendar…</p>}><Body /></Suspense>;
}

function dateLabel(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

async function Body() {
  await connection();
  const { events } = await loadCalendar();
  if (await calendarStale()) after(() => refreshBoard().catch(() => undefined));
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = events.filter((event) => event.date >= today);
  const recent = events.filter((event) => event.date < today).reverse();
  return (
    <div className="grid">
      <header>
        <p className="kicker">Economic calendar</p>
        <h1>Market movers</h1>
        <p className="muted">The big U.S. economic reports and Fed meetings coming up, and the ones just released. Dates come from the St. Louis Fed&apos;s FRED release calendar and the Federal Reserve&apos;s published meeting schedule.</p>
      </header>
      {events.length === 0 ? <p className="muted">The calendar is unavailable right now. Check back in a few minutes.</p> : null}
      {upcoming.length ? (
        <section className="grid" aria-labelledby="up">
          <h2 id="up">Coming up</h2>
          <div className="list">
            {upcoming.map((event) => (
              <div key={event.key} className="list-row">
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span className="row-title">{event.title}</span>
                  <span className="row-sub">{event.why}</span>
                  <span className="row-sub faint small">{event.category} · {event.source}{event.note ? ` · ${event.note}` : ""}</span>
                </span>
                <span className="row-end"><span className="num strong">{dateLabel(event.date)}</span>{event.importance === "high" ? <span className="badge">Big one</span> : null}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}
      {recent.length ? (
        <section className="grid" aria-labelledby="past">
          <h2 id="past">Just released</h2>
          <div className="list">
            {recent.map((event) => (
              <div key={event.key} className="list-row">
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span className="row-title">{event.title}</span>
                  <span className="row-sub faint small">{event.category}</span>
                </span>
                <span className="row-end"><span className="num">{dateLabel(event.date)}</span></span>
              </div>
            ))}
          </div>
        </section>
      ) : null}
      <p className="faint small">Ticq does not show forecasts or &quot;consensus&quot; numbers because there is no free real source for them. Release dates are the agencies&apos; own schedules and can move. FOMC dates: <a href={FOMC_SOURCE} target="_blank" rel="noopener noreferrer">federalreserve.gov</a>. Release dates via FRED®; Ticq is not endorsed or certified by the Federal Reserve Bank of St. Louis.</p>
    </div>
  );
}
