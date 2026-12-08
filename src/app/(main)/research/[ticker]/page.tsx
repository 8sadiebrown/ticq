import { friendlyDollars } from "@/lib/engine/units";
import { Suspense, type ReactNode } from "react";
import { after } from "next/server";
import Link from "next/link";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { StockChart } from "@/components/price-chart";
import { StoryRow } from "@/components/story";
import { watchFromResearch } from "@/lib/actions";
import { buildChecklist } from "@/lib/engine/checklist";
import { formatChange, formatValue, formExplainer, SECTION_TITLE, type Filing, type Financials, type MetricRow, type SectionId } from "@/lib/engine/sec";
import { parseRange, validSymbol, type Range } from "@/lib/engine/series";
import { NOT_ADVICE } from "@/lib/engine/types";
import { newsToStories } from "@/lib/finnhub/merge";
import { compact, money, signedPct } from "@/lib/format";
import { pageWorld } from "@/lib/page-world";
import { getSubscriptions, readFeeds, subscribedStories } from "@/lib/premium";
import { loadResearch, matchingFeedItems, warmFilings } from "@/lib/research";
import { sectionsStale, type SectionDoc } from "@/lib/sec";
import { ensureLinks, ensureSummaries, readSummaries } from "@/lib/summaries/store";

export const maxDuration = 60;

type Params = { ticker: string };
type Query = { range?: string; watched?: string; error?: string; period?: string };

export default function Page({ params, searchParams }: { params: Promise<Params>; searchParams: Promise<Query> }) {
  return <Suspense fallback={<div className="grid"><div className="skeleton h" /><div className="skeleton block" /></div>}><Body params={params} searchParams={searchParams} /></Suspense>;
}

function Fold({ id, title, hint, open, children }: { id: string; title: string; hint?: string; open?: boolean; children: ReactNode }) {
  return (
    <details className="fold" id={id} open={open}>
      <summary>
        <span className="fold-title">{title}</span>
        {hint ? <span className="fold-hint">{hint}</span> : null}
      </summary>
      <div className="fold-body">{children}</div>
    </details>
  );
}

function exchangeName(raw: string): string {
  if (/nasdaq/i.test(raw)) return "Nasdaq";
  if (/new york stock exchange|nyse/i.test(raw)) return /arca/i.test(raw) ? "NYSE Arca" : /american|mkt/i.test(raw) ? "NYSE American" : "NYSE";
  return raw.split(/\s+-\s+|,/)[0].trim();
}

function longDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m) return iso;
  return new Date(Date.UTC(y, m - 1, d || 1)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function latestIndex(values: (number | null)[]): number {
  for (let index = values.length - 1; index >= 0; index--) if (values[index] !== null) return index;
  return -1;
}

function Metric({ row, fin }: { row: MetricRow; fin: Financials }) {
  const index = latestIndex(row.annual);
  const yoy = index >= 0 ? row.annualYoy[index] : null;
  const older = index >= 0 && index < fin.annual.length - 1;
  const hasQuarters = row.quarterly.some((value) => value !== null);
  return (
    <details className="metric">
      <summary>
        <span className="metric-name">{row.label}</span>
        <span className="metric-now">
          <span className="num strong">{index >= 0 ? formatValue(row.annual[index], row.unit) : "—"}</span>
          {yoy !== null ? <span className={`num small ${yoy >= 0 ? "up" : "down"}`}>{formatChange(yoy, row.unit)}</span> : null}
          {older ? <span className="faint small">{fin.annual[index].label}</span> : null}
        </span>
      </summary>
      <p className="small">{row.explain}</p>
      <div className="metric-tables">
        <table className="mini">
          <caption className="small faint">By fiscal year</caption>
          <tbody>
            {fin.annual.map((period, i) => ({ period, i })).reverse().map(({ period, i }) => (
              <tr key={period.end}>
                <th scope="row">{period.label}</th>
                <td className="num">{formatValue(row.annual[i], row.unit)}</td>
                <td className={`num small ${(row.annualYoy[i] ?? 0) >= 0 ? "up" : "down"}`}>{formatChange(row.annualYoy[i], row.unit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {hasQuarters ? (
          <table className="mini">
            <caption className="small faint">Recent quarters (vs a year earlier)</caption>
            <tbody>
              {fin.quarterly.map((period, i) => ({ period, i })).reverse().map(({ period, i }) => (
                <tr key={period.end}>
                  <th scope="row">{period.label}</th>
                  <td className="num">{formatValue(row.quarterly[i], row.unit)}</td>
                  <td className={`num small ${(row.quarterlyYoy[i] ?? 0) >= 0 ? "up" : "down"}`}>{formatChange(row.quarterlyYoy[i], row.unit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </div>
      <p className="small look-for"><strong>What to look for:</strong> {row.lookFor}</p>
      <p className="faint tiny">From XBRL tag{row.tags.length > 1 ? "s" : ""} {row.tags.slice(0, 3).join(", ")}</p>
    </details>
  );
}

function FilingSummary({ title, filing, doc }: { title: string; filing: Filing; doc: SectionDoc | null }) {
  const order: SectionId[] = ["business", "risks", "mdna"];
  const ids = doc ? order.filter((id) => doc.sections[id]) : [];
  const pending = !doc || (doc.aiStatus === "pending");
  return (
    <div className="filing-card">
      <div className="filing-head">
        <strong>{title}</strong>
        <span className="faint small">{filing.form} · filed {longDate(filing.filed)}{filing.reportDate ? ` · period ending ${longDate(filing.reportDate)}` : ""}</span>
      </div>
      {!doc ? (
        <p className="muted small">Ticq is reading this filing now. Refresh in a minute to see the plain-English summary.</p>
      ) : doc.status === "none" || !ids.length ? (
        <p className="muted small">Ticq couldn&apos;t find the usual sections in this filing&apos;s main document. The full filing is linked below.</p>
      ) : (
        ids.map((id) => {
          const bullets = doc.ai?.[id];
          return (
            <div key={id} className="filing-section">
              <h4>{SECTION_TITLE[id]}</h4>
              {bullets?.length ? (
                <>
                  <ul className="bullets">{bullets.map((bullet) => <li key={bullet}>{friendlyDollars(bullet)}</li>)}</ul>
                  {doc.means?.[id] ? <p className="means small"><strong>What this means for you:</strong> {friendlyDollars(doc.means[id])}</p> : null}
                </>
              ) : (
                <>
                  <p className="small excerpt">{doc.sections[id]?.excerpt || "This section has no plain summary yet."}</p>
                  <p className="faint tiny">{pending ? "Opening text from the filing. A plain-English summary is on its way." : "Opening text from the filing."}</p>
                </>
              )}
            </div>
          );
        })
      )}
      {doc?.ai && Object.keys(doc.ai).length ? <p className="faint tiny">Summarized by Gemini from the filing&apos;s own text and checked so every figure appears in the filing. It can still miss nuance; the filing is the source of record.</p> : null}
      <p className="small"><a href={filing.url} target="_blank" rel="noopener noreferrer">Read the full {filing.form} on SEC.gov <ExternalLink size={13} aria-hidden="true" /></a></p>
    </div>
  );
}

async function Body({ params, searchParams }: { params: Promise<Params>; searchParams: Promise<Query> }) {
  const { ticker: raw } = await params;
  const query = await searchParams;
  const ticker = decodeURIComponent(raw).trim().toUpperCase();
  const world = await pageWorld();
  if (!validSymbol(ticker)) {
    return <div className="grid page"><Link className="back" href="/research"><ArrowLeft size={18} aria-hidden="true" /> Research</Link><p>That doesn&apos;t look like a ticker.</p></div>;
  }
  const range = parseRange(query.range);
  const data = await loadResearch(ticker);
  const known = Boolean(data.entry || data.profile || data.quote);
  if (!known) {
    return (
      <div className="grid page">
        <Link className="back" href="/research"><ArrowLeft size={18} aria-hidden="true" /> Research</Link>
        <h1>{ticker}</h1>
        <p className="muted">Ticq couldn&apos;t find a US-listed company with this ticker. <Link href={`/research?q=${encodeURIComponent(ticker)}`}>Search by name instead</Link>.</p>
      </div>
    );
  }

  // News: Finnhub company news (30 days) with the existing summary and real-link pipeline, plus subscribed publishers.
  const rawNews = data.news.slice(0, 20);
  const stories = newsToStories(rawNews, await readSummaries(rawNews.map((item) => item.id)));
  after(() => ensureSummaries(stories.filter((story) => !story.summary).map((story) => ({ ...story, summary: rawNews.find((item) => item.id === story.id)?.summary ?? "" })), { budget: 4, deadlineMs: 20_000 }).catch(() => undefined));
  after(() => ensureLinks(stories.map((story) => ({ id: story.id, url: story.url, headline: story.headline, source: story.source })), { budget: 6, deadlineMs: 15_000 }).catch(() => undefined));
  const subscriptions = await getSubscriptions(world.user.id).catch(() => []);
  const feed = subscriptions.length ? await readFeeds(subscriptions).catch(() => ({ items: [], stale: [] })) : { items: [], stale: [] };
  const subscribed = subscribedStories(matchingFeedItems(feed.items, ticker, data.name), 3);

  // Filings: extract and summarize the latest 10-K and 10-Q after the page is sent (once per filing, then cached).
  if (data.latest10K || data.latest10Q) {
    const filings = [data.latest10K, data.latest10Q];
    const docs = [data.sections10K, data.sections10Q];
    if (filings.some((filing, index) => filing && filing.form !== "20-F" && (!docs[index] || sectionsStale(docs[index]) || docs[index]?.aiStatus === "pending"))) {
      after(() => warmFilings(filings, docs, data.name).catch(() => undefined));
    }
  }

  const fin = data.financials;
  const risks = data.sections10K?.ai?.risks ?? [];
  const named = matchingFeedItems(data.news.map((item) => ({ id: item.id, source: item.source, sourceName: item.source, headline: item.headline, summary: "", url: item.url, publishedAt: item.publishedAt })), ticker, data.name);
  const newsForChecklist = named.length ? [...named, ...data.news.filter((item) => !named.some((n) => n.id === item.id))] : data.news;
  const allChecks = buildChecklist({ fin, pe: data.metric?.pe ?? null, risks, news: newsForChecklist });
  // Without SEC data most checks are empty; list those briefly instead of repeating "not available".
  const checklist = fin ? allChecks : allChecks.filter((item) => item.finding);
  const waiting = fin ? [] : allChecks.filter((item) => !item.finding);
  const change = data.quote ? data.quote.price / data.quote.prevClose - 1 : null;
  const watching = world.watch.includes(ticker);
  const holding = world.holdings.find((row) => row.ticker === ticker);
  const recent = data.filings.filter((filing) => ["10-K", "10-Q", "8-K", "DEF 14A", "20-F", "40-F"].includes(filing.form)).slice(0, 12);

  return (
    <div className="grid page research">
      <Link className="back" href="/research"><ArrowLeft size={18} aria-hidden="true" /> Research</Link>
      <header className="page-head">
        <p className="kicker"><span className="ticker">{ticker}</span>{data.profile?.exchange ? ` · ${exchangeName(data.profile.exchange)}` : ""}{data.profile?.industry ? ` · ${data.profile.industry}` : ""}</p>
        <h1>{data.name}</h1>
        {data.quote ? (
          <p className="price num">{money(data.quote.price, 2)} {change !== null ? <span className={change >= 0 ? "up" : "down"}>{signedPct(change)}</span> : null} <span className="faint small">today</span></p>
        ) : (
          <p className="muted small">No live quote available.</p>
        )}
        <div className="row research-actions">
          <form action={watchFromResearch}>
            <input type="hidden" name="ticker" value={ticker} />
            {watching ? <input type="hidden" name="remove" value="1" /> : null}
            <button className={watching ? "btn-ghost" : "btn"} type="submit">{watching ? "✓ On your watchlist" : "+ Watchlist"}</button>
          </form>
          <Link className="btn-ghost" href={`/portfolio?ticker=${encodeURIComponent(ticker)}#add`} style={{ display: "inline-flex", alignItems: "center" }}>{holding ? "Add to holding" : "Add to portfolio"}</Link>
        </div>
        {query.watched ? <p className="small up" role="status">Added to your watchlist.</p> : null}
        {query.error === "unknown" ? <p className="small down" role="alert">Ticq couldn&apos;t confirm that ticker, so it wasn&apos;t added.</p> : null}
      </header>

      <section className="panel" aria-label="Price chart">
        <StockChart ticker={ticker} range={range} name={data.name} href={(next: Range) => `/research/${encodeURIComponent(ticker)}?range=${next}`} />
        <div className="stats">
          <div><span className="faint small">Market cap</span><strong className="num">{data.profile?.marketCap ? compact(data.profile.marketCap) : "—"}</strong></div>
          <div><span className="faint small">P/E</span><strong className="num">{data.metric?.pe ? data.metric.pe.toFixed(1) : "—"}</strong></div>
          <div><span className="faint small">Shares out</span><strong className="num">{fin?.sharesOutstanding ? formatValue(fin.sharesOutstanding.value, "shares") : "—"}</strong></div>
        </div>
      </section>

      {data.secUnavailable ? <p className="panel small muted">SEC data is unavailable right now, so financials and filings may be missing or out of date. Try again later.</p> : null}
      {!data.entry && data.secMapAvailable ? <p className="panel small muted">This ticker isn&apos;t in SEC&apos;s company list (funds and many non-US companies aren&apos;t), so there are no filings or financials to show.</p> : null}

      <Fold id="checklist" title="Before you invest" hint={`${allChecks.length} things worth checking`} open>
        <ol className="checklist">
          {checklist.map((item) => (
            <li key={item.id}>
              <strong>{item.question}</strong>
              <span className="finding">{item.finding ?? "Not available from the filings."}</span>
              <span className="muted small">{item.why}</span>
            </li>
          ))}
        </ol>
        {waiting.length ? <p className="small muted">Also worth checking once SEC data is available: {waiting.map((item) => item.question.replace(/\?$/, "").toLowerCase()).join("; ")}.</p> : null}
        {data.latest10K && !risks.length ? <p className="faint tiny">Top risks appear here once the latest annual report has been summarized.</p> : null}
        <p className="disclaimer">{NOT_ADVICE}</p>
      </Fold>

      {fin ? (
        <Fold id="financials" title="Key financials" hint={`From SEC filings · ${fin.annual.at(-1)?.label ?? ""}`}>
          <p className="small muted">Tap a number for five years of history, recent quarters, and what to look for. Changes are versus the year before.</p>
          <div className="metrics">
            {fin.rows.map((row) => <Metric key={row.id} row={row} fin={fin} />)}
          </div>
          {fin.sharesOutstanding ? <p className="faint tiny">Shares outstanding: {formatValue(fin.sharesOutstanding.value, "shares")} as of {longDate(fin.sharesOutstanding.asOf)} (cover of the latest filing).</p> : null}
          <p className="faint tiny">Source: SEC XBRL company facts. Fiscal years are named by the year they end in. Free cash flow and margins are worked out by Ticq from the reported figures.</p>
        </Fold>
      ) : data.entry ? (
        <Fold id="financials" title="Key financials" hint="Unavailable">
          <p className="small muted">No standard financial data is available from SEC for this company right now.</p>
        </Fold>
      ) : null}

      {data.entry && (data.latest10K || data.latest10Q || recent.length) ? (
        <Fold id="filings" title="Filings" hint={data.latest10K ? `Latest annual report ${longDate(data.latest10K.filed)}` : "Recent SEC filings"}>
          {data.latest10K && data.latest10K.form === "10-K" ? <FilingSummary title="Latest annual report" filing={data.latest10K} doc={data.sections10K} /> : null}
          {data.latest10Q ? <FilingSummary title="Latest quarterly report" filing={data.latest10Q} doc={data.sections10Q} /> : null}
          <h3 className="small faint">Recent filings</h3>
          <div className="list flush">
            {recent.map((filing) => (
              <a key={filing.accession} className="list-row link-row" href={filing.url} target="_blank" rel="noopener noreferrer">
                <span style={{ minWidth: 0 }}>
                  <span className="row-title"><span className="badge form">{filing.form}</span> {longDate(filing.filed)}</span>
                  <span className="row-sub">{formExplainer(filing.form, filing.items)}</span>
                </span>
                <ExternalLink size={15} aria-hidden="true" className="faint" />
              </a>
            ))}
          </div>
          <p className="small"><a href={`https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${data.entry.cik}&type=&dateb=&owner=include&count=40`} target="_blank" rel="noopener noreferrer">All filings on SEC.gov <ExternalLink size={13} aria-hidden="true" /></a></p>
        </Fold>
      ) : null}

      <Fold id="news" title="News" hint={stories.length ? `${data.news.length} stories in 30 days` : "Last 30 days"}>
        {subscribed.length ? (
          <>
            <h3 className="small faint">From publishers you subscribe to</h3>
            <div className="list flush">
              {subscribed.map((story) => (
                <a key={story.id} className="list-row link-row" href={story.url} target="_blank" rel="noopener noreferrer">
                  <span style={{ minWidth: 0 }}>
                    <span className="row-title clamp-2">{story.headline}</span>
                    <span className="s-meta">{story.source}<span className="sub-badge">You subscribe</span></span>
                  </span>
                  <ExternalLink size={15} aria-hidden="true" className="faint" />
                </a>
              ))}
            </div>
          </>
        ) : null}
        {stories.length ? (
          <div className="list flush">
            {stories.map((story) => <StoryRow key={story.id} story={story} href={`/story/${encodeURIComponent(story.id)}?t=${ticker}`} />)}
          </div>
        ) : (
          <p className="small muted">No company news in the last 30 days.</p>
        )}
      </Fold>

      <p className="disclaimer">Prices from Finnhub and Twelve Data; financials and filings from SEC EDGAR. {NOT_ADVICE}</p>
    </div>
  );
}
