import { Suspense } from "react";
import { after } from "next/server";
import { articleLink, ensureLinks, ensureSummaries, readLinks } from "@/lib/summaries/store";
import { needsResolve } from "@/lib/summaries/links";
import Link from "next/link";
import { ShareButton } from "@/components/share-button";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { byline, cleanCopy, isGenericLine, sameText } from "@/lib/copy";
import { holdingChips, publishedIso, signedDollars } from "@/components/story";
import { pageWorld } from "@/lib/page-world";
import { findStory } from "@/lib/story-read";

export const metadata = { title: "Story" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ t?: string; d?: string }> };

export default function Page(props: Props) {
  return (
    <Suspense fallback={<div className="grid"><div className="skeleton h" /><div className="skeleton block" /></div>}>
      <Read {...props} />
    </Suspense>
  );
}

async function Read({ params, searchParams }: Props) {
  const { id } = await params;
  const query = await searchParams;
  const world = await pageWorld();
  const ticker = query.t?.toUpperCase().replace(/[^A-Z.]/g, "").slice(0, 8);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(query.d ?? "") ? query.d : undefined;
  const story = await findStory(decodeURIComponent(id), world.stories, { ticker, date });
  const back = ticker ? { href: `/watchlist/${ticker}`, label: ticker } : date ? { href: `/brief/archive/${date}`, label: "Past brief" } : { href: "/brief", label: "Brief" };

  if (!story) {
    return (
      <article className="read">
        <Link className="back" href={back.href}><ArrowLeft size={18} aria-hidden="true" /> {back.label}</Link>
        <h1>This story is no longer available</h1>
        <p className="muted">It has rolled out of the news feed. Today&apos;s brief has the latest.</p>
        <Link className="btn" href="/brief">Open today&apos;s brief</Link>
      </article>
    );
  }

  const inFeed = world.stories.some((item) => item.id === story.id);
  if (story.live && !cleanCopy(story.summary)) {
    // First read of a story without a summary: fetch it after this page is sent, so the next view has it.
    const target = { id: story.id, url: story.url, headline: story.headline, source: story.source, summary: "" };
    after(() => ensureSummaries([target], { budget: 1, deadlineMs: 20_000 }).catch(() => undefined));
  }
  const resolved = await readLinks([story.id]);
  const url = articleLink(story, resolved);
  if (!url && needsResolve(story.url)) {
    // The feed link is a redirect page: find the real article after this page is sent (cached for everyone).
    const target = { id: story.id, url: story.url, headline: story.headline, source: story.source };
    after(() => ensureLinks([target], { budget: 1, deadlineMs: 20_000 }).catch(() => undefined));
  }
  const subscribed = Boolean((story as { subscribed?: boolean }).subscribed);
  const chains = (inFeed ? world.impact.chains.filter((chain) => chain.storyId === story.id) : world.chainsFor([story]))
    .sort((a, b) => Math.abs(b.estimatedDollar) - Math.abs(a.estimatedDollar));
  const summary = cleanCopy(story.summary);
  const takeaway = cleanCopy(story.takeaway);
  const why = takeaway && !sameText(takeaway, summary) && !sameText(takeaway, story.headline) ? takeaway : "";
  const means = cleanCopy(story.meansForYou);
  const perHolding = holdingChips(chains).map((row) => {
    const top = chains.find((chain) => chain.ticker === row.ticker)!;
    return { ...row, mechanism: isGenericLine(top.mechanism) ? "" : cleanCopy(top.mechanism), you: top.you, detail: cleanCopy(top.detail) };
  });
  const held = new Set(perHolding.map((row) => row.ticker));
  const named = [...new Set([...story.direct.map((item) => item.ticker), ...story.tickers])].filter((item) => !held.has(item) && world.companies[item]).slice(0, 6);
  const meta = byline(story.source, publishedIso(story));
  const howLines = perHolding.filter((row) => row.detail);

  return (
    <article className="read">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <Link className="back" href={back.href}><ArrowLeft size={18} aria-hidden="true" /> {back.label}</Link>
        <ShareButton title={story.headline} path={"/story/" + encodeURIComponent(story.id)} />
      </div>
      {meta || subscribed ? <p className="s-meta">{meta}{subscribed ? <span className="sub-badge">You subscribe</span> : null}</p> : null}
      <h1>{story.headline}</h1>
      {summary ? <p className="lede">{summary}</p> : null}

      {why || means || perHolding.length ? (
        <section className="read-box" aria-labelledby="why-you">
          <h2 id="why-you">Why it matters to you</h2>
          {why ? <p>{why}</p> : null}
          {means && !sameText(means, why) ? <p>{means}</p> : null}
          {perHolding.length ? (
            <ul className="impact-list">
              {perHolding.slice(0, 4).map((row) => (
                <li key={row.ticker}>
                  <Link href={`/watchlist/${row.ticker}`} className={`tchip ${row.dollar >= 0 ? "up" : "down"}`}>{row.ticker} {signedDollars(row.dollar)}</Link>
                  <span>
                    {row.mechanism && !sameText(row.mechanism, why) ? <>{row.mechanism} </> : null}
                    <span className="muted">{row.you}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {url ? (
        <a className="btn wide" href={url} target="_blank" rel="noopener noreferrer">
          Read full article <ExternalLink size={16} aria-hidden="true" />
        </a>
      ) : null}
      {url && subscribed ? (
        <p className="faint small" style={{ marginTop: -6 }}>Opens on the publisher&apos;s site, where you&apos;re signed in with your own subscription.</p>
      ) : null}

      {named.length ? (
        <section aria-label="Companies in this story" className="chips">
          {named.map((item) => <Link key={item} className="tchip" href={`/watchlist/${item}`}>{item}</Link>)}
        </section>
      ) : null}

      {howLines.length ? (
        <details className="more">
          <summary>How Ticq estimated this</summary>
          {howLines.slice(0, 4).map((row) => <p key={row.ticker}><strong>{row.ticker}.</strong> {row.detail}</p>)}
        </details>
      ) : null}
    </article>
  );
}
