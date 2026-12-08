import Link from "next/link";
import { byline, cleanCopy, isGenericLine, sameText } from "@/lib/copy";
import type { ImpactChain } from "@/lib/engine/impact";

export type StoryCardData = {
  id: string;
  headline: string;
  summary?: string;
  takeaway: string;
  source: string;
  url?: string;
  publishedAt?: string;
  hoursAgo?: number;
  tickers?: string[];
  direct?: { ticker: string }[];
  /** From a paywalled publisher the reader subscribes to. */
  subscribed?: boolean;
};

/** Net illustrated dollars per holding for one story, biggest first. */
export function holdingChips(chains: ImpactChain[]): { ticker: string; dollar: number }[] {
  const byTicker = new Map<string, number>();
  for (const chain of chains) byTicker.set(chain.ticker, (byTicker.get(chain.ticker) ?? 0) + chain.estimatedDollar);
  return [...byTicker.entries()]
    .map(([ticker, dollar]) => ({ ticker, dollar }))
    .filter((row) => Math.round(row.dollar) !== 0)
    .sort((a, b) => Math.abs(b.dollar) - Math.abs(a.dollar));
}

export function signedDollars(value: number): string {
  const rounded = Math.round(value);
  return `${rounded >= 0 ? "+" : "−"}$${Math.abs(rounded).toLocaleString("en-US")}`;
}

export function publishedIso(story: { publishedAt?: string; hoursAgo?: number }): string | undefined {
  if (story.publishedAt) return story.publishedAt;
  if (typeof story.hoursAgo === "number") return new Date(Date.now() - story.hoursAgo * 3_600_000).toISOString();
  return undefined;
}

/** The one line under a headline: the story's own cause → effect, never a repeat of the headline. */
export function previewLine(story: StoryCardData, chains: ImpactChain[]): string {
  const own = cleanCopy(story.summary) || cleanCopy(story.takeaway);
  if (own && !sameText(own, story.headline)) return own;
  const top = [...chains]
    .filter((chain) => !isGenericLine(chain.mechanism))
    .sort((a, b) => Math.abs(b.estimatedDollar) - Math.abs(a.estimatedDollar))[0];
  return top ? cleanCopy(top.mechanism) : "";
}

/** One card style for every story in the app: byline, headline, one explanation line, real chips. Tapping opens the read view. */
/** The cause → effect line under a summary ("why it matters"), when it says something the summary does not. */
export function whyLine(story: StoryCardData): string {
  const summary = cleanCopy(story.summary);
  const why = cleanCopy(story.takeaway);
  if (!summary || !why || sameText(why, summary) || sameText(why, story.headline)) return "";
  return why;
}

export function StoryCard({ story, chains = [], href, showWhy = false }: { story: StoryCardData; chains?: ImpactChain[]; href?: string; showWhy?: boolean }) {
  const meta = byline(story.source, publishedIso(story));
  const line = previewLine(story, chains);
  const why = showWhy ? whyLine(story) : "";
  const chips = holdingChips(chains).slice(0, 3);
  const named = chips.length ? [] : (story.direct ?? []).map((item) => item.ticker).filter((ticker, index, list) => list.indexOf(ticker) === index).slice(0, 3);
  return (
    <Link className="s-card" href={href ?? `/story/${encodeURIComponent(story.id)}`}>
      {meta || story.subscribed ? <span className="s-meta">{meta}{story.subscribed ? <span className="sub-badge">You subscribe</span> : null}</span> : null}
      <span className="s-title">{story.headline}</span>
      {line ? <span className="s-text">{line}</span> : null}
      {why ? <span className="s-why"><span aria-hidden="true">→ </span>{why}</span> : null}
      {chips.length || named.length ? (
        <span className="chips">
          {chips.map((chip) => (
            <span key={chip.ticker} className={`tchip ${chip.dollar >= 0 ? "up" : "down"}`}>
              {chip.ticker} {signedDollars(chip.dollar)}
            </span>
          ))}
          {named.map((ticker) => <span key={ticker} className="tchip">{ticker}</span>)}
        </span>
      ) : null}
    </Link>
  );
}

/** A compact one-line story row for lists inside a panel (company news, past briefs). */
export function StoryRow({ story, href }: { story: StoryCardData; href: string }) {
  const meta = byline(story.source, publishedIso(story));
  const summary = cleanCopy(story.summary);
  return (
    <Link className="list-row link-row" href={href}>
      <span style={{ minWidth: 0 }}>
        <span className="row-title clamp-2">{story.headline}</span>
        {summary ? <span className="row-sub clamp-2">{summary}</span> : null}
        {meta || story.subscribed ? <span className="s-meta" style={{ marginTop: 4 }}>{meta}{story.subscribed ? <span className="sub-badge">You subscribe</span> : null}</span> : null}
      </span>
      <span className="chev" aria-hidden="true">›</span>
    </Link>
  );
}
