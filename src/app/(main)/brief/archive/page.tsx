import { Suspense } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { all } from "@/lib/db";
import { longDate } from "@/lib/format";
import { pageWorld } from "@/lib/page-world";
import { listEditionDates } from "@/lib/story-read";

export const metadata = { title: "Past briefs" };

export default function Page() {
  return <Suspense fallback={<div className="grid"><div className="skeleton h" /><div className="skeleton block" /></div>}><Body /></Suspense>;
}

async function Body() {
  const world = await pageWorld();
  const rows = await all<{ payload: string }>("select payload from documents where kind = 'brief' and id like ?", [`${world.user.id}:%`]);
  const dates = [...new Set([...(await listEditionDates(30)), ...rows.map((row) => (JSON.parse(row.payload) as { localDate: string }).localDate)])]
    .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))
    .sort()
    .reverse()
    .slice(0, 30);
  return (
    <div className="grid">
      <Link className="back" href="/brief"><ArrowLeft size={18} aria-hidden="true" /> Brief</Link>
      <h1>Past briefs</h1>
      {dates.length ? (
        <div className="list">
          {dates.map((date) => (
            <Link key={date} className="list-row link-row" href={`/brief/archive/${date}`}>
              <span className="row-title">{longDate(new Date(`${date}T12:00:00Z`), "UTC")}</span>
              <span className="chev" aria-hidden="true">›</span>
            </Link>
          ))}
        </div>
      ) : (
        <p className="muted">Your past briefs will collect here, one per morning.</p>
      )}
    </div>
  );
}
