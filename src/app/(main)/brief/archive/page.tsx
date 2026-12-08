import { Suspense } from "react";
import Link from "next/link";
import { all } from "@/lib/db";
import { pageWorld } from "@/lib/page-world";

export const metadata = { title: "Archive" };

export default function Page() {
  return <Suspense fallback={<p className="muted">Loading archive…</p>}><Body /></Suspense>;
}

async function Body() {
  const world = await pageWorld();
  const rows = await all<{ id: string; payload: string }>("select id, payload from documents where kind = 'brief' and id like ?", [`${world.user.id}:%`]);
  const dates = rows
    .map((row) => (JSON.parse(row.payload) as { localDate: string }).localDate)
    .sort()
    .reverse();
  return (
    <div>
      <h1>Past briefs</h1>
      <ul>
        {dates.map((date) => (
          <li key={date}><Link href="/brief">{date}</Link> · sample Ticq 7am Brief</li>
        ))}
      </ul>
    </div>
  );
}
