import { Suspense } from "react";
import { cleanCopy } from "@/lib/copy";
import { pageWorld } from "@/lib/page-world";
import { currentUser } from "@/lib/auth";
import { liveWeeklyRecap } from "@/lib/weekly-recap";

export const metadata = { title: "Weekly recap" };

export default function Page() {
  return <Suspense fallback={<div className="grid"><div className="skeleton h" /><div className="skeleton block" /></div>}><Body /></Suspense>;
}

async function Body() {
  const world = await pageWorld();
  const user = await currentUser();
  const stored = world.recap as { takeaway: string; meansForYou: string; sections: { label: string; text: string }[]; detail: string } | null;
  // Always compute from the current holdings and prices, so a Sunday snapshot from before holdings were added never sticks.
  const live = user ? await liveWeeklyRecap(user, new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: user.timezone || "America/New_York" })).catch(() => null) : null;
  const recap = live ?? stored;
  if (!recap) return <div className="grid page"><h1>Weekly recap</h1><p className="muted">Your first recap arrives Sunday evening.</p></div>;
  const means = cleanCopy(recap.meansForYou);
  return (
    <div className="grid page">
      <header className="page-head">
        <p className="kicker">Sunday recap</p>
        <h1>Your week</h1>
      </header>
      <section className="read-box">
        <p className="lede" style={{ fontWeight: 600 }}>{cleanCopy(recap.takeaway)}</p>
        {means ? <p className="muted">{means}</p> : null}
      </section>
      <div className="list">
        {recap.sections.map((section) => (
          <div key={section.label} className="list-row" style={{ display: "block" }}>
            <span className="s-meta">{section.label}</span>
            <span className="row-sub" style={{ color: "var(--ink)", fontSize: 15.5 }}>{cleanCopy(section.text)}</span>
          </div>
        ))}
      </div>
      {cleanCopy(recap.detail) ? (
        <details className="more"><summary>How this was put together</summary><p>{cleanCopy(recap.detail)}</p></details>
      ) : null}
    </div>
  );
}
