import { Suspense } from "react";
import { Disclosure, ImpactMap, ViewSwitch } from "@/components/client";
import { money } from "@/lib/format";
import { pageWorld } from "@/lib/page-world";

export const metadata = { title: "Impact" };

export default function Page({ searchParams }: { searchParams: Promise<{ book?: string }> }) {
  return <Suspense fallback={<p className="muted">Loading impact…</p>}><Body searchParams={searchParams} /></Suspense>;
}

async function Body({ searchParams }: { searchParams: Promise<{ book?: string }> }) {
  const query = await searchParams;
  const world = await pageWorld(query.book);
  const stories = world.stories
    .map((story) => ({
      id: story.id,
      headline: story.headline,
      chains: world.impact.chains.filter((chain) => chain.storyId === story.id).map((chain) => ({
        ticker: chain.ticker,
        direction: chain.direction,
        primaryFactor: chain.primaryFactor,
        estimatedDollar: chain.estimatedDollar,
        takeaway: chain.takeaway,
      })),
    }))
    .filter((story) => story.chains.length > 0);
  return (
    <div className="grid">
      <header>
        <p className="kicker">News impact engine</p>
        <h1>From the story to the holding</h1>
        <p className="muted">{world.label}. Net illustrated exposure {money(world.impact.summary.netDollar)}. Estimates, not guarantees.</p>
        {world.both ? <ViewSwitch view={world.view} /> : null}
      </header>
      <section className="panel">
        <ImpactMap stories={stories} />
      </section>
      {world.impact.chains.map((chain) => (
        <article key={`${chain.storyId}-${chain.ticker}`} className="story">
          <p className="badge">{chain.ticker} · {chain.direction} · {chain.channel}</p>
          <Disclosure takeaway={chain.takeaway} meansForYou={chain.meansForYou} label="See factors and dollars">
            <p>{chain.detail}</p>
          </Disclosure>
        </article>
      ))}
    </div>
  );
}
