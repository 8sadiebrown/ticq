import { Suspense } from "react";
import { notFound } from "next/navigation";
import { CandleChart, Disclosure, GlossaryText } from "@/components/client";
import { Why } from "@/components/why";
import { COMPANIES } from "@/lib/catalog";
import { explainMetric, explainTickerMove } from "@/lib/engine/explain";
import { displaySummary } from "@/lib/finnhub/merge";
import { compact, filingLabel, filingTitleIsRedundant, money, signedPct } from "@/lib/format";
import { pageWorld } from "@/lib/page-world";
import { getCompanyLive } from "@/lib/finnhub/client";
import { sma } from "@/lib/engine/market";

export async function generateStaticParams() {
  return [{ ticker: "AAPL" }];
}

export default function Page({ params }: { params: Promise<{ ticker: string }> }) {
  return <Suspense fallback={<p className="muted">Loading company…</p>}><Body params={params} /></Suspense>;
}

async function Body({ params }: { params: Promise<{ ticker: string }> }) {
  const { ticker: raw } = await params;
  const ticker = raw.toUpperCase();
  const world = await pageWorld();
  const base = world.companies[ticker];
  const quote = world.quotes[ticker];
  if (!base || !quote) notFound();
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
  const liveNews = (liveCompany?.news ?? []).map((item) => ({ id: item.id, headline: item.headline, takeaway: item.summary, live: true }));
  const liveFilings = (liveCompany?.filings ?? []).map((item) => ({ ...item, summary: "Live Finnhub filing.", live: true }));
  const change = quote.price / quote.prev_close - 1;
  const bars = world.candles[ticker] ?? [];
  const chains = world.impact.chains.filter((chain) => chain.ticker === ticker);
  const news = [
    ...liveNews,
    ...world.stories.filter((story) => story.tickers.includes(ticker) || story.direct.some((item) => item.ticker === ticker)).map((story) => ({ ...story, live: Boolean(story.live) })),
  ];
  const filings = [...liveFilings, ...world.filings.filter((filing) => filing.ticker === ticker).map((filing) => ({ ...filing, live: false }))];
  const earnings = world.earnings.filter((event) => event.ticker === ticker);
  const beta = world.betas[ticker];
  const move = explainTickerMove({
    ticker,
    name: company.name,
    changePct: change,
    stories: world.stories,
    companies: COMPANIES,
    sectorName: company.sector,
    sectorChange: world.sectors.find((sector) => sector.name === company.sector)?.changePct,
    marketChange: world.markets.find((item) => item.symbol === "SPX")?.changePct,
    earningsSoon: earnings.some((event) => event.status === "upcoming"),
  });
  return (
    <div className="grid" style={{ maxWidth: 880 }}>
      <header>
        <p className="kicker">{company.sector} · {company.exchange}</p>
        <h1>{company.name}</h1>
        <p className="num" style={{ fontSize: 32 }}>{money(quote.price, 2)} <span className={change >= 0 ? "up" : "down"}>{signedPct(change)}</span> <span className="badge">{quote.live ? "Live quote" : "Sample quote"}</span></p>
        <Why {...explainMetric(quote.live ? "live" : "sample")} />
        <Why {...move} />
        <p className="muted">{company.plain}</p>
      </header>
      <section className="panel">
        <Disclosure
          takeaway={move.line}
          meansForYou={move.meansForYou}
          label="Why the number moved"
        >
          <p>{move.detail}</p>
          <p>Market cap {compact(company.marketCap)} · HQ {company.hq}</p>
          <Why {...explainMetric("pe")} />
          <p className="num">P/E {company.pe ?? "n/a"}</p>
          <Why {...explainMetric("dividend")} />
          <p className="num">Dividend yield {(company.dividendYield * 100).toFixed(1)}%</p>
          {beta ? <Why {...explainMetric("beta")} /> : null}
          {beta ? <p>Computed betas: {Object.entries(beta).filter(([, value]) => Math.abs(value) >= 0.15).map(([factor, value]) => `${factor} ${value.toFixed(2)}`).join(", ") || "none above the noise floor"}.</p> : null}
        </Disclosure>
        <CandleChart bars={bars} ma={sma(bars.map((bar) => bar.close), 20)} />
      </section>
      <section className="panel">
        <h2>Impact timeline</h2>
        {chains.map((chain) => (
          <div key={chain.storyId} style={{ marginTop: 10 }}>
            <Disclosure takeaway={chain.takeaway} meansForYou={chain.meansForYou} label="See the chain">
              <GlossaryText text={chain.detail} />
            </Disclosure>
          </div>
        ))}
        {world.predictions.filter((row) => row.ticker === ticker).map((row) => (
          <p key={row.madeOn + row.story} className="muted">{row.madeOn}: called {row.direction} on “{row.story}”. Next day {row.return1d === null ? "n/a" : signedPct(row.return1d)}.</p>
        ))}
      </section>
      <section className="panel">
        <h2>Company news</h2>
        {news.map((story) => {
          const blurb = displaySummary(story.headline, story.takeaway, story.live ? "Finnhub" : "the brief");
          const show = blurb !== story.headline;
          return <p key={story.id}><span className="badge">{story.live ? "Live" : "Sample"}</span> <strong>{story.headline}</strong>{show ? ` — ${blurb}` : null}</p>;
        })}
      </section>
      <section className="panel">
        <h2>Filings and earnings</h2>
        {filings.map((filing) => {
          const label = filingLabel(filing.form, filing.filedAt);
          const extra = filing.title && !filingTitleIsRedundant(filing.form, filing.title) && filing.title !== label ? filing.title : "";
          const note = filing.summary === "Live Finnhub filing." ? "" : filing.summary;
          return (
            <p key={`${filing.form}-${filing.filedAt}`} className="filing-line">
              <span className="badge">{filing.live ? "Live" : "Sample"}</span>
              <span>{label}{extra ? ` — ${extra}` : ""}{note ? `. ${note}` : ""}</span>
            </p>
          );
        })}
        {earnings.map((event) => (
          <div key={event.ticker + event.when}>
            <Why {...explainMetric(event.when ? "earnings" : "unannounced")} />
            <p>{event.when || "No date announced"}: {event.status}. Estimate {event.epsEstimate ?? "n/a"}. {event.summary}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
