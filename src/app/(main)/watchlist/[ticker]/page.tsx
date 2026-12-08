import { Suspense } from "react";
import { after } from "next/server";
import { ensureLinks, ensureSummaries, readSummaries } from "@/lib/summaries/store";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { StockChart } from "@/components/price-chart";
import { parseRange, type Range } from "@/lib/engine/series";
import { holdingChips, signedDollars, StoryRow } from "@/components/story";
import { COMPANIES } from "@/lib/catalog";
import { cleanCopy, isGenericLine } from "@/lib/copy";
import { explainTickerMove } from "@/lib/engine/explain";
import { newsToStories } from "@/lib/finnhub/merge";
import { compact, filingLabel, filingTitleIsRedundant, money, signedPct } from "@/lib/format";
import { pageWorld } from "@/lib/page-world";
import { getCompanyLive } from "@/lib/finnhub/client";

export async function generateStaticParams() {
  return [{ ticker: "AAPL" }];
}

export default function Page({ params, searchParams }: { params: Promise<{ ticker: string }>; searchParams: Promise<{ range?: string }> }) {
  return <Suspense fallback={<div className="grid"><div className="skeleton h" /><div className="skeleton block" /></div>}><Body params={params} searchParams={searchParams} /></Suspense>;
}

async function Body({ params, searchParams }: { params: Promise<{ ticker: string }>; searchParams: Promise<{ range?: string }> }) {
  const { ticker: raw } = await params;
  const range = parseRange((await searchParams).range);
  const ticker = raw.toUpperCase();
  const world = await pageWorld();
  const base = world.companies[ticker];
  const quote = world.quotes[ticker];
  // Names outside Ticq's sample universe open on the research page, which works for any US-listed company.
  if (!base || !quote) redirect(`/research/${encodeURIComponent(ticker)}`);
  const company = { ...base };
  const liveCompany = await getCompanyLive(ticker).catch(() => null);
  if (liveCompany?.profile) {
    company.name = liveCompany.profile.name || company.name;
    company.exchange = liveCompany.profile.exchange || company.exchange;
    company.industry = liveCompany.profile.industry || company.industry;
    if (liveCompany.profile.marketCap) company.marketCap = liveCompany.profile.marketCap;
  }
  if (liveCompany?.metric) {
    if (liveCompany.metric.pe) company.pe = liveCompany.metric.pe;
    if (liveCompany.metric.dividendYield !== null) company.dividendYield = liveCompany.metric.dividendYield;
  }
  const change = quote.price / quote.prev_close - 1;
  const chains = world.impact.chains.filter((chain) => chain.ticker === ticker).sort((a, b) => Math.abs(b.estimatedDollar) - Math.abs(a.estimatedDollar));
  const holding = world.holdings.find((row) => row.ticker === ticker);
  const feedNews = world.stories.filter((story) => story.tickers.includes(ticker) || story.direct.some((item) => item.ticker === ticker));
  const rawNews = (liveCompany?.news ?? []).slice(0, 8);
  const liveNews = newsToStories(rawNews, await readSummaries(rawNews.map((item) => item.id))).filter((story) => !feedNews.some((item) => item.id === story.id));
  // Missing summaries are fetched after the page is sent, never while it renders.
  after(() => ensureSummaries(liveNews.filter((story) => !story.summary).map((story) => ({ ...story, summary: rawNews.find((item) => item.id === story.id)?.summary ?? "" })), { budget: 4, deadlineMs: 20_000 }).catch(() => undefined));
  // Real article links for "Read full article" (Finnhub's company links are redirect pages).
  after(() => ensureLinks(liveNews.map((story) => ({ id: story.id, url: story.url, headline: story.headline, source: story.source })), { budget: 6, deadlineMs: 15_000 }).catch(() => undefined));
  const filings = [
    ...(liveCompany?.filings ?? []),
    ...world.filings.filter((filing) => filing.ticker === ticker),
  ].slice(0, 4);
  const earnings = world.earnings.filter((event) => event.ticker === ticker);
  const next = earnings.find((event) => event.status === "upcoming");
  const move = explainTickerMove({
    ticker,
    name: company.name,
    changePct: change,
    stories: world.stories,
    companies: COMPANIES,
    sectorName: company.sector,
    sectorChange: world.sectors.find((sector) => sector.name === company.sector)?.changePct,
    marketChange: world.indexes.find((item) => item.id === "SPX")?.changePct ?? undefined,
    earningsSoon: Boolean(next),
  });
  const record = world.predictions.filter((row) => row.ticker === ticker);
  return (
    <div className="grid page">
      <Link className="back" href="/watchlist"><ArrowLeft size={18} aria-hidden="true" /> Watchlist</Link>
      <header className="page-head">
        <p className="kicker"><span className="ticker">{ticker}</span> · {company.sector}</p>
        <h1>{company.name}</h1>
        <p className="price num">{money(quote.price, 2)} <span className={change >= 0 ? "up" : "down"}>{signedPct(change)}</span></p>
        <p className="muted">{cleanCopy(move.line)}</p>
        <p className="small"><Link href={`/research/${ticker}`}>Research {ticker}: financials, filings and a checklist ›</Link></p>
      </header>

      <section className="panel chart-panel">
        <StockChart ticker={ticker} range={range} name={company.name} href={(next: Range) => `/watchlist/${ticker}?range=${next}`} />
        <div className="stats">
          <div><span className="faint small">Market cap</span><strong className="num">{compact(company.marketCap)}</strong></div>
          <div><span className="faint small">P/E</span><strong className="num">{company.pe ? company.pe.toFixed(1) : "—"}</strong></div>
          <div><span className="faint small">Dividend</span><strong className="num">{company.dividendYield ? `${(company.dividendYield * 100).toFixed(1)}%` : "—"}</strong></div>
        </div>
      </section>

      {holding ? (
        <section className="panel">
          <h2>Your position</h2>
          <div className="stats">
            <div><span className="faint small">Shares</span><strong className="num">{holding.shares}</strong></div>
            <div><span className="faint small">Value</span><strong className="num">{money(holding.value)}</strong></div>
            <div><span className="faint small">Today</span><strong className={`num ${holding.day >= 0 ? "up" : "down"}`}>{signedDollars(holding.day)}</strong></div>
          </div>
        </section>
      ) : null}

      {chains.length ? (
        <section className="grid" aria-labelledby="news-reach">
          <h2 id="news-reach">How today&apos;s news reaches {ticker}</h2>
          <div className="list">
            {chains.slice(0, 4).map((chain, index, list) => {
              const chip = holdingChips([chain])[0];
              // Several stories often share one mechanism ("Greater China is a large piece of Apple's sales"); say it once.
              const mechanism = isGenericLine(chain.mechanism) ? "" : cleanCopy(chain.mechanism);
              const repeat = list.slice(0, index).some((other) => cleanCopy(other.mechanism) === mechanism);
              return (
                <Link key={chain.storyId} className="list-row link-row" href={`/story/${encodeURIComponent(chain.storyId)}`}>
                  <span style={{ minWidth: 0 }}>
                    <span className="row-title clamp-2">{chain.headline}</span>
                    {mechanism && !repeat ? <span className="row-sub clamp-2">{mechanism}</span> : null}
                  </span>
                  {chip ? <span className={`num small nowrap ${chip.dollar >= 0 ? "up" : "down"}`}>{signedDollars(chip.dollar)}</span> : <span className="chev" aria-hidden="true">›</span>}
                </Link>
              );
            })}
          </div>
        </section>
      ) : null}

      {feedNews.length || liveNews.length ? (
        <section className="grid" aria-labelledby="company-news">
          <h2 id="company-news">News</h2>
          <div className="list">
            {[...feedNews, ...liveNews].slice(0, 8).map((story) => (
              <StoryRow key={story.id} story={story} href={`/story/${encodeURIComponent(story.id)}?t=${ticker}`} />
            ))}
          </div>
        </section>
      ) : null}

      <section className="panel">
        <h2>About</h2>
        <p className="muted">{company.plain}</p>
        {next ? <p className="small"><strong>Next earnings:</strong> {next.when || "date not announced"}{next.epsEstimate ? ` · EPS est. ${next.epsEstimate}` : ""}</p> : null}
        {filings.length ? (
          <details className="more">
            <summary>Recent filings</summary>
            {filings.map((filing) => {
              const label = filingLabel(filing.form, filing.filedAt);
              const extra = filing.title && !filingTitleIsRedundant(filing.form, filing.title) && filing.title !== label ? ` — ${filing.title}` : "";
              return filing.url ? (
                <p key={`${filing.form}-${filing.filedAt}`}><a href={filing.url} target="_blank" rel="noopener noreferrer">{label}{extra}</a></p>
              ) : (
                <p key={`${filing.form}-${filing.filedAt}`}>{label}{extra}</p>
              );
            })}
          </details>
        ) : null}
        {record.length ? (
          <details className="more">
            <summary>Ticq&apos;s track record on {ticker}</summary>
            {record.map((row) => (
              <p key={row.madeOn + row.story} className="small">{row.madeOn}: leaned {row.direction} on “{row.story}”. Next day {row.return1d === null ? "n/a" : signedPct(row.return1d)}.</p>
            ))}
          </details>
        ) : null}
      </section>
    </div>
  );
}
