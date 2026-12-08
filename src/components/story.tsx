"use client";

import { useState } from "react";
import { ArrowDownRight, ArrowUpRight, Landmark, Newspaper, X, Zap } from "lucide-react";
import { Disclosure, GlossaryText, PlayButton } from "./client";
import { money } from "@/lib/format";
import type { NewsLink } from "@/lib/engine/explain";
import type { ImpactChain } from "@/lib/engine/impact";

export type StoryView = {
  id: string;
  headline: string;
  takeaway: string;
  meansForYou: string;
  detail: string;
  source: string;
  url: string;
  sentiment: string;
  live?: boolean;
  tickers: string[];
  regions: string[];
  assetClasses: string[];
  category?: string;
};

function tone(sentiment: string) {
  if (sentiment === "positive") return "up";
  if (sentiment === "negative") return "down";
  return "";
}

export function StoryCard({
  story,
  chains,
  impactScore,
  links = [],
}: {
  story: StoryView;
  chains: ImpactChain[];
  impactScore: number;
  links?: NewsLink[];
}) {
  const [open, setOpen] = useState(false);
  const [openLink, setOpenLink] = useState<string | null>(null);
  const direction = tone(story.sentiment);
  const shown = links.slice(0, 4);
  const expanded = shown.find((link) => `${link.kind}-${link.ticker}` === openLink);
  return (
    <>
      <article className="card">
        <div className="story-row">
          <button type="button" className="story-row" onClick={() => setOpen(true)}>
            <span>
              <span className={`chip ${direction}`}><Newspaper size={14} aria-hidden="true" /> {story.category || "Markets"}</span>
              <h2 style={{ fontSize: 18, marginTop: 8 }}>{story.headline}</h2>
              {story.takeaway && story.takeaway.trim() !== story.headline.trim() ? <p className="muted" style={{ margin: "4px 0 8px" }}>{story.takeaway}</p> : null}
              <span className="chip"><Zap size={14} aria-hidden="true" /> Impact {impactScore}</span>
            </span>
          </button>
          <PlayButton
            compact
            label={`Play ${story.headline}`}
            tracks={[{ id: story.id, title: story.headline, text: `${story.headline}. ${story.takeaway} ${story.meansForYou}` }]}
          />
        </div>
        <div className="row">
          {shown.map((link) => {
            const key = `${link.kind}-${link.ticker}`;
            return (
              <button
                key={key}
                type="button"
                className={`chip ticker ${link.direction === "negative" ? "down" : "up"}`}
                aria-expanded={openLink === key}
                onClick={() => setOpenLink((current) => (current === key ? null : key))}
              >
                {link.direction === "negative" ? <ArrowDownRight size={14} aria-hidden="true" /> : <ArrowUpRight size={14} aria-hidden="true" />}
                {link.kind === "direct" ? "Direct" : "Indirect"} {link.ticker}
              </button>
            );
          })}
        </div>
        {expanded ? <p className="why-open">{expanded.line}</p> : null}
      </article>
      {open ? (
        <div className="sheet-back" role="presentation" onClick={() => setOpen(false)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={`story-${story.id}`} onClick={(event) => event.stopPropagation()}>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <span className="chip">{story.live ? "Live" : "From the brief"}</span>
              <button type="button" className="icon-btn" aria-label="Close story" onClick={() => setOpen(false)}><X size={18} /></button>
            </div>
            <h2 id={`story-${story.id}`}>{story.headline}</h2>
            <Disclosure
              defaultOpen
              takeaway={<GlossaryText text={story.takeaway} />}
              meansForYou={<><strong>What this means for you. </strong><GlossaryText text={story.meansForYou} /></>}
              label="See the full note"
            >
              <p><GlossaryText text={story.detail} /></p>
              <p>Sentiment {story.sentiment}. Regions {story.regions.join(", ") || "broad"}. Assets {story.assetClasses.join(", ") || "markets"}.</p>
              <p><a href={story.url}>Read the source</a> · {story.source}</p>
            </Disclosure>
            <h3><Landmark size={16} aria-hidden="true" /> Impact chain</h3>
            {chains.length === 0 ? <p className="muted">No holding in this view sits on a clear path from this story.</p> : null}
            {chains.map((chain) => (
              <div key={chain.ticker} style={{ marginTop: 10 }}>
                <Disclosure
                  takeaway={<GlossaryText text={chain.takeaway} />}
                  meansForYou={<GlossaryText text={chain.meansForYou} />}
                  label={`See the chain for ${chain.ticker}`}
                >
                  <p className="num">{chain.direction} · about {money(chain.estimatedDollar)}</p>
                  <p><GlossaryText text={chain.detail} /></p>
                </Disclosure>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </>
  );
}
