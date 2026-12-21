import { Suspense } from "react";
import Link from "next/link";
import { ViewSwitch } from "@/components/client";
import { AddLotForm } from "@/components/lots-form";
import { holdingChips, signedDollars } from "@/components/story";
import { deleteLot, importHoldings, startPractice, updateLot } from "@/lib/actions";
import { COMPANIES } from "@/lib/catalog";
import { cleanCopy } from "@/lib/copy";
import { STARTING_LOT_NOTE } from "@/lib/db";
import { explainTickerMove } from "@/lib/engine/explain";
import { lotTotals } from "@/lib/engine/lots";
import { localDateKeyInZone, resolveTimeZone } from "@/lib/engine/time";
import { money, signedPct } from "@/lib/format";
import { pageWorld } from "@/lib/page-world";
import { loadClub, type MyClub } from "@/lib/clubs";
import { createClub, joinClub, leaveClub } from "@/lib/actions";

export const metadata = { title: "Portfolio" };

type Query = { book?: string; error?: string; open?: string; ticker?: string; clubError?: string };

export default function Page({ searchParams }: { searchParams: Promise<Query> }) {
  return <Suspense fallback={<div className="grid"><div className="skeleton h" /><div className="skeleton block" /></div>}><Body searchParams={searchParams} /></Suspense>;
}

function alertTitle(title: string) {
  const out = title.replace(/^Ticq\s*·\s*/i, "");
  return out.charAt(0).toUpperCase() + out.slice(1);
}

function shortDate(iso: string): string {
  const date = new Date(`${iso}T12:00:00Z`);
  if (!iso) return "Date unknown";
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function ClubPanel({ club, error, meId }: { club: MyClub | null; error?: string; meId: string }) {
  return (
    <details className="panel panel-details" id="club" open={Boolean(error) || undefined}>
      <summary>{club ? club.name : "Investing club"}</summary>
      {error ? <p className="down small" role="alert">{error}</p> : null}
      {club ? (
        <>
          <p className="faint small">Ranked by practice-portfolio return since each person joined. Real holdings never count. {club.memberCount === 1 ? "Share your join code so others can join." : null}</p>
          <div className="list flush">
            {club.standings.map((row) => (
              <div key={row.userId} className="list-row">
                <span>{row.rank ? `${row.rank}. ` : ""}{row.name}{row.userId === meId ? " (you)" : ""}</span>
                <span className="num">{row.returnPct === null ? "Prices loading" : signedPct(row.returnPct)}</span>
              </div>
            ))}
          </div>
          <p className="faint small">Join code <span className="num">{club.code}</span> · {club.memberCount} {club.memberCount === 1 ? "member" : "members"}</p>
          <form action={leaveClub}><button className="btn quiet" type="submit">Leave club</button></form>
        </>
      ) : (
        <div className="grid">
          <p className="muted small">Compete with friends on practice portfolios. Only display names are shown, and only practice returns count. Create a club to get a join code, or join one with a code a friend shared.</p>
          <form className="row" action={createClub}>
            <label className="field">Club name<input name="name" maxLength={40} required /></label>
            <button className="btn" type="submit">Create a club</button>
          </form>
          <form className="row" action={joinClub}>
            <label className="field">Join code<input name="code" maxLength={12} autoCapitalize="characters" required /></label>
            <button className="btn" type="submit">Join</button>
          </form>
        </div>
      )}
    </details>
  );
}

function shares(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 6 });
}

function usd(value: number): string {
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

async function Body({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const world = await pageWorld(query.book);
  const club = world.prefs.usePractice && world.hasPracticeBook ? await loadClub(world.user.id, world.quotes) : null;
  const today = localDateKeyInZone(new Date(), resolveTimeZone(world.user.timezone));
  const storyNotes = world.stories.map((story) => ({ headline: story.headline, takeaway: story.takeaway, detail: story.detail, direct: story.direct }));
  const marketChange = world.indexes.find((item) => item.id === "SPX")?.changePct ?? undefined;
  const invested = world.holdings.reduce((sum, holding) => sum + holding.value, 0);
  const basis = world.holdings.reduce((sum, holding) => sum + holding.shares * holding.avgCost, 0);
  const unrealized = invested - basis;
  const day = world.holdings.reduce((sum, holding) => sum + holding.day, 0);
  const dayPct = world.equity - day > 0 ? day / (world.equity - day) : 0;
  // Realized gains for every ticker in this view, including ones sold out completely.
  const realizedBy = new Map<string, number>();
  for (const key of new Set(world.lots.map((lot) => `${lot.book}:${lot.ticker}`))) {
    const [book, ticker] = key.split(":");
    const totals = lotTotals(world.lots.filter((lot) => lot.book === book && lot.ticker === ticker));
    realizedBy.set(ticker, (realizedBy.get(ticker) ?? 0) + totals.realized);
  }
  const realized = [...realizedBy.values()].reduce((sum, value) => sum + value, 0);
  const showBook = world.view === "combined" && world.both;
  const books: { kind: "real" | "practice"; label: string; cash?: number }[] = [
    { kind: "real", label: "Real" },
    ...(world.hasPracticeBook && world.user.use_practice ? [{ kind: "practice" as const, label: "Practice", cash: world.cash.practice || undefined }] : []),
  ];
  const practiceCash = world.prefs.usePractice ? world.cash.practice : 0;
  const defaultBook = world.view === "practice" ? "practice" : world.view === "real" ? "real" : world.holdings.some((holding) => holding.books.includes("real")) ? "real" : books.some((book) => book.kind === "practice") ? "practice" : "real";
  const options = world.universe.map((company) => ({ ticker: company.ticker, name: company.name, price: world.quotes[company.ticker]?.price ?? company.price }));
  // One row per story that reaches this book, biggest dollar effect first.
  const byStory = new Map<string, typeof world.impact.chains>();
  for (const chain of world.impact.chains) byStory.set(chain.storyId, [...(byStory.get(chain.storyId) ?? []), chain]);
  const topStories = [...byStory.entries()]
    .map(([id, chains]) => ({ id, chains, weight: chains.reduce((sum, chain) => sum + Math.abs(chain.estimatedDollar), 0) }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 3);
  const alerts = world.notifications.filter((item) => world.holdings.some((holding) => holding.ticker === item.ticker));

  return (
    <div className="grid page">
      <header className="page-head">
        <p className="kicker">Portfolio · {world.label}</p>
        <p className="big num">{money(world.equity, 0)}</p>
        {world.holdings.length ? (
          <p className={`num ${day >= 0 ? "up" : "down"}`} style={{ margin: 0, fontWeight: 650 }}>{signedDollars(day)} ({signedPct(dayPct)}) today</p>
        ) : null}
        {world.both ? <div style={{ marginTop: 12 }}><ViewSwitch view={world.view} /></div> : null}
        {query.error ? <p className="down" role="alert">{query.error}</p> : null}
      </header>

      {!world.personal ? (
        <section className="cta-card" aria-labelledby="start">
          <h2 id="start">Start with practice money or your real holdings</h2>
          <p>A practice portfolio gives you $10,000 in pretend money to trade. Or add the stocks you really own, one purchase at a time, below.</p>
          <form action={startPractice}><button className="btn" type="submit">Start practice with $10k</button></form>
        </section>
      ) : null}

      {world.personal && !world.hasPracticeBook ? (
        <form action={startPractice} className="row" style={{ justifyContent: "space-between" }}>
          <span className="muted small">Want to try ideas with pretend money too?</span>
          <button className="btn-ghost" type="submit">Start practice with $10k</button>
        </form>
      ) : null}

      {world.holdings.length ? (
        <section className="stat-grid" aria-label="Summary">
          <div className="stat">
            <span className="faint small">Unrealized gain</span>
            <strong className={`num ${unrealized >= 0 ? "up" : "down"}`}>{signedDollars(unrealized)}</strong>
            <span className="faint small num">{basis > 0 ? signedPct(unrealized / basis) : "—"} on {money(basis, 0)} cost</span>
          </div>
          <div className="stat">
            <span className="faint small">{practiceCash ? "Practice cash" : "Realized gains"}</span>
            <strong className={`num ${practiceCash ? "" : realized >= 0 ? "up" : "down"}`}>{practiceCash ? money(practiceCash, 0) : signedDollars(realized)}</strong>
            <span className="faint small num">{practiceCash ? `Realized ${signedDollars(realized)}` : `vs S&P ${signedPct(world.benchReturn)}`}</span>
          </div>
        </section>
      ) : null}

      <section className="grid" aria-labelledby="holdings">
        <div className="section-head">
          <h2 id="holdings">Holdings</h2>
          <a className="see-all" href="#add">+ Add transaction</a>
        </div>
        {world.holdings.length ? (
          <div className="list">
            {world.holdings.map((holding) => {
              const lots = world.lots.filter((lot) => lot.ticker === holding.ticker);
              const cost = holding.shares * holding.avgCost;
              const gain = holding.value - cost;
              const why = cleanCopy(explainTickerMove({
                ticker: holding.ticker,
                name: holding.name,
                changePct: holding.changePct,
                day: holding.day,
                stories: storyNotes,
                companies: COMPANIES,
                sectorName: holding.sector,
                sectorChange: world.sectors.find((sector) => sector.name === holding.sector)?.changePct,
                marketChange,
                earningsSoon: world.earnings.some((event) => event.ticker === holding.ticker && event.status === "upcoming"),
              }).line);
              const realizedHere = realizedBy.get(holding.ticker) ?? 0;
              return (
                <details key={holding.ticker} className="holding" open={query.open === holding.ticker} id={`h-${holding.ticker}`}>
                  <summary>
                    <span style={{ minWidth: 0 }}>
                      <span className="row-title"><span className="ticker">{holding.ticker}</span> <span className="faint small">{holding.name}</span></span>
                      <span className="holding-sub num">{shares(holding.shares)} sh · avg {usd(holding.avgCost)}</span>
                    </span>
                    <span className="row-end">
                      <span className="num strong">{money(holding.value, 0)}</span>
                      <span className={`num small ${gain >= 0 ? "up" : "down"}`}>{signedDollars(gain)} ({cost > 0 ? signedPct(gain / cost) : "—"})</span>
                    </span>
                  </summary>
                  <div className="holding-body">
                    <div className="kv">
                      <div><span>Shares</span><strong>{shares(holding.shares)}</strong></div>
                      <div><span>Avg cost</span><strong>{usd(holding.avgCost)}</strong></div>
                      <div><span>Cost basis</span><strong>{money(cost, 0)}</strong></div>
                      <div><span>Value</span><strong>{money(holding.value, 0)}</strong></div>
                      <div><span>Unrealized</span><strong className={gain >= 0 ? "up" : "down"}>{signedDollars(gain)}</strong></div>
                      <div><span>Today</span><strong className={holding.day >= 0 ? "up" : "down"}>{signedDollars(holding.day)} <span className="small">{signedPct(holding.changePct)}</span></strong></div>
                      {Math.round(realizedHere) !== 0 ? <div><span>Realized</span><strong className={realizedHere >= 0 ? "up" : "down"}>{signedDollars(realizedHere)}</strong></div> : null}
                    </div>
                    {why ? <p className="muted small" style={{ margin: 0 }}>{why}</p> : null}
                    <div className="section-head">
                      <strong className="small">Transactions ({lots.length})</strong>
                      <Link className="see-all" href={`/watchlist/${holding.ticker}`}>News &amp; chart</Link>
                    </div>
                    <div className="grid" style={{ gap: 6 }}>
                      {lots.map((lot) => (
                        <details key={lot.id} className="lot">
                          <summary>
                            <span style={{ minWidth: 0 }}>
                              <span className={`lot-side ${lot.side}`}>{lot.side}</span>
                              <span className="num">{shares(lot.shares)} @ {usd(lot.price)}</span>
                              <span className="faint small"> · {shortDate(lot.at)}{showBook ? ` · ${lot.book === "real" ? "Real" : "Practice"}` : ""}</span>
                              {lot.note && lot.note !== STARTING_LOT_NOTE ? <span className="faint small"> · {lot.note}</span> : null}
                              {lot.note === STARTING_LOT_NOTE ? <span className="faint small"> · starting position</span> : null}
                            </span>
                            <span className="faint small">Edit</span>
                          </summary>
                          <form action={updateLot}>
                            <input type="hidden" name="id" value={lot.id} />
                            <div className="seg" role="radiogroup" aria-label="Buy or sell">
                              <label><input type="radio" name="side" value="buy" defaultChecked={lot.side === "buy"} /> Buy</label>
                              <label><input type="radio" name="side" value="sell" defaultChecked={lot.side === "sell"} /> Sell</label>
                            </div>
                            <div className="form-grid">
                              <div className="field date-field">
                                <label>Date<input name="at" type="date" defaultValue={lot.at} max={today} /></label>
                                <label className="check-inline"><input type="checkbox" name="unknownDate" defaultChecked={!lot.at} /> I don&apos;t know the date</label>
                              </div>
                              <label className="field shares-field">Shares<input name="shares" type="number" inputMode="decimal" min="0" step="any" defaultValue={lot.shares} required /></label>
                              <label className="field">Price<input name="price" type="number" inputMode="decimal" min="0" step="any" defaultValue={lot.price} required /></label>
                              <label className="field">Fees<input name="fees" type="number" inputMode="decimal" min="0" step="any" defaultValue={lot.fees || ""} /></label>
                              <label className="field span-2">Note<input name="note" maxLength={140} defaultValue={lot.note} /></label>
                            </div>
                            <div className="row">
                              <button className="btn" type="submit">Save</button>
                              <button className="btn-ghost down" type="submit" formAction={deleteLot} formNoValidate>Delete</button>
                            </div>
                          </form>
                        </details>
                      ))}
                    </div>
                    <Link className="see-all" href={`/portfolio?ticker=${holding.ticker}${query.book ? `&book=${query.book}` : ""}#add`}>+ Add a {holding.ticker} transaction</Link>
                  </div>
                </details>
              );
            })}
          </div>
        ) : (
          <p className="muted">{world.personal ? "No holdings yet. Add your first transaction below." : "Nothing here yet."}</p>
        )}
        <p className="faint small" style={{ margin: 0 }}>Average cost includes fees. Realized gains on sells use the average-cost method: each sale is measured against the average price of the shares you held at the time.</p>
      </section>

      <section className="panel" id="add" aria-labelledby="add-title">
        <h2 id="add-title">Add a transaction</h2>
        <p className="muted small" style={{ margin: 0 }}>Bought the same stock more than once? Add each purchase with its own date, shares and price.</p>
        <AddLotForm options={options} books={books} defaultBook={defaultBook} defaultTicker={(query.ticker ?? "").toUpperCase().replace(/[^A-Z.]/g, "").slice(0, 8)} today={today} />
      </section>

      {topStories.length ? (
        <section className="grid" aria-labelledby="news-impact">
          <div className="section-head">
            <h2 id="news-impact">News moving your holdings</h2>
            <Link className="see-all" href="/portfolio/impact">Impact map</Link>
          </div>
          <div className="list">
            {topStories.map((row) => (
              <Link key={row.id} href={`/story/${encodeURIComponent(row.id)}`} className="list-row link-row">
                <span style={{ minWidth: 0 }}>
                  <span className="row-title clamp-2">{row.chains[0].headline}</span>
                  <span className="chips" style={{ marginTop: 6 }}>
                    {holdingChips(row.chains).slice(0, 3).map((chip) => (
                      <span key={chip.ticker} className={`tchip ${chip.dollar >= 0 ? "up" : "down"}`}>{chip.ticker} {signedDollars(chip.dollar)}</span>
                    ))}
                  </span>
                </span>
                <span className="chev" aria-hidden="true">›</span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {world.holdings.length ? (
        <section className="grid" aria-labelledby="insights">
          <div className="section-head">
            <h2 id="insights">Insights</h2>
            <Link className="see-all" href="/portfolio/insights">All insights</Link>
          </div>
          <div className="list">
            {world.insights.slice(0, 3).map((insight) => (
              <Link key={insight.id} href="/portfolio/insights" className="list-row link-row">
                <span style={{ minWidth: 0 }}>
                  <span className="row-title clamp-2">{cleanCopy(insight.takeaway)}</span>
                  {cleanCopy(insight.meansForYou) ? <span className="row-sub clamp-2">{cleanCopy(insight.meansForYou)}</span> : null}
                </span>
                <span className="chev" aria-hidden="true">›</span>
              </Link>
            ))}
            {alerts.slice(0, 2).map((alert) => (
              <Link key={alert.id} href="/alerts" className="list-row link-row">
                <span style={{ minWidth: 0 }}>
                  <span className="row-title clamp-2">{alertTitle(alert.title)}</span>
                  {cleanCopy(alert.body) ? <span className="row-sub clamp-2">{cleanCopy(alert.body)}</span> : null}
                </span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {world.prefs.usePractice && world.hasPracticeBook ? <ClubPanel club={club} error={query.clubError} meId={world.user.id} /> : null}

      <details className="panel panel-details" id="import">
        <summary>Import from a CSV</summary>
        <form className="grid" action={importHoldings} style={{ marginTop: 8 }}>
          <p className="muted small" style={{ margin: 0 }}>
            Two formats work. <strong>Holdings:</strong> ticker, shares, cost_basis, purchase_date (sets each ticker to one starting purchase).{" "}
            <strong>Transactions:</strong> date, ticker, side, shares, price, fees (adds each row; exact duplicates are skipped). Imports go to your real holdings. Leave the date blank if you don&apos;t know it; it will show as &quot;Date unknown&quot;.
          </p>
          <textarea name="csv" rows={6} placeholder={"Paste your CSV here, e.g.\ndate,ticker,side,shares,price,fees\n2026-03-12,AMZN,buy,5,180,0"} />
          <button className="btn" type="submit">Import</button>
        </form>
      </details>
    </div>
  );
}
