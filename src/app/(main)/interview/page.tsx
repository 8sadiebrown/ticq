import { Suspense } from "react";
import { Disclosure } from "@/components/client";
import { talkingPoints } from "@/lib/engine/market";
import { pageWorld } from "@/lib/page-world";

export const metadata = { title: "Interview prep" };

export default function Page() {
  return <Suspense fallback={<p className="muted">Loading notes…</p>}><Body /></Suspense>;
}

async function Body() {
  const world = await pageWorld();
  const holding = world.holdings[0];
  const company = holding ? world.companies[holding.ticker] : undefined;
  const notes = talkingPoints({
    stories: world.stories.map((story) => ({ headline: story.headline, takeaway: story.takeaway })),
    pitch: holding && company ? { ticker: holding.ticker, name: company.name, reason: company.plain } : undefined,
  });
  return (
    <div className="grid" style={{ maxWidth: 760 }}>
      <p className="kicker">Interview prep</p>
      <h1>Markets talking points</h1>
      <article className="panel">
        <h2>Walk me through what is happening</h2>
        <Disclosure takeaway={notes.walkthrough} meansForYou="Lead with the plain version. Name the headline second. Say what you do not know." label="How to use this note">
          <p>{notes.detail}</p>
        </Disclosure>
      </article>
      {notes.pitch ? (
        <article className="panel">
          <h2>Pitch me a stock</h2>
          <Disclosure takeaway={notes.pitch} meansForYou="A learning pitch names the business, the recent news, and what would make the story wrong. It is not a recommendation.">
            <p>{company?.summary}</p>
          </Disclosure>
        </article>
      ) : null}
    </div>
  );
}
