import Link from "next/link";
import { toggleWatch } from "@/lib/actions";
import { WATCHING_NOTE, type WatchIdea } from "@/lib/engine/watching";

/** "Worth watching": educational ideas from today's stories, each with tickers to add to the watchlist. */
export function WorthWatching({ ideas, watch }: { ideas: WatchIdea[]; watch: string[] }) {
  if (!ideas.length) return null;
  const watching = new Set(watch);
  return (
    <section className="grid" aria-labelledby="worth-watching">
      <div className="section-head">
        <h2 id="worth-watching">Worth watching</h2>
        <Link className="see-all" href="/watchlist">Watchlist</Link>
      </div>
      <div className="list">
        {ideas.map((idea) => (
          <div key={idea.id} className="idea">
            <span className="idea-title">{idea.title}</span>
            <p className="idea-why">{idea.why}</p>
            <Link className="idea-from" href={`/story/${encodeURIComponent(idea.storyId)}`}>From: {idea.headline}</Link>
            <div className="idea-chips">
              {idea.tickers.map((ticker) => {
                const on = watching.has(ticker);
                return (
                  <form key={ticker} action={toggleWatch}>
                    <input type="hidden" name="ticker" value={ticker} />
                    <button type="submit" className={`watch-chip${on ? " on" : ""}`} aria-label={on ? `${ticker} is on your watchlist; tap to remove` : `Add ${ticker} to your watchlist`}>
                      {on ? "✓" : "+"} {ticker}
                    </button>
                  </form>
                );
              })}
            </div>
          </div>
        ))}
        <p className="faint small" style={{ margin: 0, padding: "10px 16px 14px" }}>{WATCHING_NOTE}</p>
      </div>
    </section>
  );
}
