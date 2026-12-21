import type { BookKind, BookState, Direction, Position, ScopedPosition, UserBooks } from "./types";

export function activeBooks(user: Pick<UserBooks, "usePractice" | "useReal">): BookKind[] {
  const books: BookKind[] = [];
  if (user.usePractice) books.push("practice");
  if (user.useReal) books.push("real");
  return books;
}

/** One book: that book. Both: the saved view. Neither: an empty combined view. */
export function resolveView(user: UserBooks): UserBooks["view"] {
  const books = activeBooks(user);
  if (books.length === 0) return "combined";
  if (books.length === 1) return books[0];
  if (user.view === "practice" || user.view === "real" || user.view === "combined") return user.view;
  return "combined";
}

export function scopeLabel(user: UserBooks): string {
  const view = resolveView(user);
  if (activeBooks(user).length === 0) return "No portfolio yet";
  if (view === "practice") return "Practice portfolio";
  if (view === "real") return "Real holdings";
  return "Practice + real, combined";
}

export function positionsInScope(books: BookState[], user: UserBooks): ScopedPosition[] {
  const view = resolveView(user);
  const enabled = new Set(activeBooks(user));
  const chosen = books.filter((book) => enabled.has(book.kind) && (view === "combined" || book.kind === view));
  return mergePositions(chosen.flatMap((book) => book.positions.map((position) => ({ ...position, book: book.kind }))));
}

export function cashInScope(books: BookState[], user: UserBooks): { practice: number; real: number; total: number } {
  const view = resolveView(user);
  const enabled = new Set(activeBooks(user));
  let practice = 0;
  let real = 0;
  for (const book of books) {
    if (!enabled.has(book.kind)) continue;
    if (view !== "combined" && book.kind !== view) continue;
    if (book.kind === "practice") practice += book.cash;
    else real += book.cash;
  }
  return { practice, real, total: practice + real };
}

export function mergePositions(positions: Position[]): ScopedPosition[] {
  const map = new Map<string, { shares: number; cost: number; books: BookKind[]; openedAt?: string }>();
  for (const position of positions) {
    if (position.shares <= 0) continue;
    const current = map.get(position.ticker);
    if (!current) {
      map.set(position.ticker, {
        shares: position.shares,
        cost: position.avgCost * position.shares,
        books: [position.book],
        openedAt: position.openedAt,
      });
      continue;
    }
    current.shares += position.shares;
    current.cost += position.avgCost * position.shares;
    if (!current.books.includes(position.book)) current.books.push(position.book);
    if (position.openedAt && (!current.openedAt || position.openedAt < current.openedAt)) {
      current.openedAt = position.openedAt;
    }
  }
  return [...map.entries()]
    .map(([ticker, row]) => ({
      ticker,
      shares: row.shares,
      avgCost: row.shares === 0 ? 0 : row.cost / row.shares,
      books: row.books,
      openedAt: row.openedAt,
    }))
    .sort((a, b) => a.ticker.localeCompare(b.ticker));
}

export type Trade = { side: "buy" | "sell"; ticker: string; shares: number; price: number; at?: string };

export type TradeResult =
  | { ok: true; book: BookState; realized: number }
  | { ok: false; error: string };

/** Same fill logic for practice and real books. Practice cash is the constraint. */
export function applyTrade(book: BookState, trade: Trade): TradeResult {
  const ticker = trade.ticker.trim().toUpperCase();
  if (!ticker) return { ok: false, error: "Enter a ticker." };
  if (!(trade.shares > 0) || !(trade.price >= 0)) {
    return { ok: false, error: "Share count and price have to be positive." };
  }
  const positions = book.positions.map((position) => ({ ...position, book: book.kind }));
  const index = positions.findIndex((position) => position.ticker === ticker);
  if (trade.side === "buy") {
    const cost = trade.shares * trade.price;
    if (book.cash + 1e-8 < cost) return { ok: false, error: "Not enough cash in this portfolio." };
    if (index === -1) {
      positions.push({
        ticker,
        shares: trade.shares,
        avgCost: trade.price,
        book: book.kind,
        openedAt: trade.at?.slice(0, 10),
      });
    } else {
      const existing = positions[index];
      const shares = existing.shares + trade.shares;
      const avgCost = (existing.shares * existing.avgCost + trade.shares * trade.price) / shares;
      positions[index] = { ...existing, shares, avgCost };
    }
    return {
      ok: true,
      realized: 0,
      book: { ...book, cash: book.cash - cost, positions },
    };
  }
  if (index === -1 || positions[index].shares + 1e-8 < trade.shares) {
    return { ok: false, error: "You cannot sell more shares than this portfolio holds." };
  }
  const existing = positions[index];
  const realized = (trade.price - existing.avgCost) * trade.shares;
  const shares = existing.shares - trade.shares;
  if (shares <= 1e-8) positions.splice(index, 1);
  else positions[index] = { ...existing, shares };
  return {
    ok: true,
    realized,
    book: { ...book, cash: book.cash + trade.shares * trade.price, positions },
  };
}

export function upsertHolding(
  book: BookState,
  holding: { ticker: string; shares: number; avgCost: number; openedAt?: string },
): BookState {
  const ticker = holding.ticker.trim().toUpperCase();
  const positions = book.positions.filter((position) => position.ticker !== ticker);
  if (holding.shares > 0) {
    positions.push({
      ticker,
      shares: holding.shares,
      avgCost: holding.avgCost,
      book: book.kind,
      openedAt: holding.openedAt,
    });
  }
  return { ...book, positions };
}

export type Quote = { price: number; prevClose: number };

export function dayPnl(position: Pick<ScopedPosition, "shares">, quote: Quote): number {
  return position.shares * (quote.price - quote.prevClose);
}

export function totalPnl(position: Pick<ScopedPosition, "shares" | "avgCost">, quote: Quote): number {
  return position.shares * quote.price - position.shares * position.avgCost;
}

export function positionValue(position: Pick<ScopedPosition, "shares">, quote: Quote): number {
  return position.shares * quote.price;
}

export type AllocationSlice = { key: string; value: number; weight: number };

export function allocation(
  positions: ScopedPosition[],
  quotes: Record<string, Quote>,
  classify: (ticker: string) => string,
): AllocationSlice[] {
  const totals = new Map<string, number>();
  let grand = 0;
  for (const position of positions) {
    const quote = quotes[position.ticker];
    if (!quote) continue;
    const value = positionValue(position, quote);
    grand += value;
    const key = classify(position.ticker);
    totals.set(key, (totals.get(key) ?? 0) + value);
  }
  return [...totals.entries()]
    .map(([key, value]) => ({ key, value, weight: grand === 0 ? 0 : value / grand }))
    .sort((a, b) => b.value - a.value);
}

export function diversificationScore(weights: number[]): number {
  if (weights.length === 0) return 0;
  const hhi = weights.reduce((sum, weight) => sum + weight * weight, 0);
  return Math.max(0, Math.min(100, Math.round((1 - hhi) * 100)));
}

export function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function dailyReturns(prices: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < prices.length; i++) {
    if (prices[i - 1] === 0) continue;
    out.push(prices[i] / prices[i - 1] - 1);
  }
  return out;
}

export function sampleVariance(values: number[]): number {
  if (values.length < 2) return 0;
  const center = mean(values);
  return values.reduce((sum, value) => sum + (value - center) ** 2, 0) / (values.length - 1);
}

/** Annualized standard deviation of daily returns. */
export function volatility(returns: number[]): number {
  return Math.sqrt(sampleVariance(returns)) * Math.sqrt(252);
}

/** Ordinary least squares beta of y on x. */
export function olsBeta(y: number[], x: number[]): number {
  const n = Math.min(y.length, x.length);
  if (n < 2) return 0;
  const ys = y.slice(-n);
  const xs = x.slice(-n);
  const mx = mean(xs);
  const my = mean(ys);
  let cov = 0;
  let variance = 0;
  for (let i = 0; i < n; i++) {
    cov += (ys[i] - my) * (xs[i] - mx);
    variance += (xs[i] - mx) ** 2;
  }
  if (variance === 0) return 0;
  return cov / variance;
}

/** Most negative peak-to-trough return. 0 if the series never falls. */
export function maxDrawdown(prices: number[]): number {
  let peak = prices[0] ?? 0;
  let worst = 0;
  for (const price of prices) {
    if (price > peak) peak = price;
    if (peak > 0) worst = Math.min(worst, price / peak - 1);
  }
  return worst;
}

export function rebase(prices: number[]): number[] {
  const first = prices.find((price) => price > 0) ?? 1;
  return prices.map((price) => (price / first) * 100);
}

export function totalReturn(prices: number[]): number {
  if (prices.length < 2 || prices[0] === 0) return 0;
  return prices[prices.length - 1] / prices[0] - 1;
}

export type HoldingDraft = { ticker: string; shares: number; costBasis: number; purchaseDate: string };

export function parseHoldingsCsv(text: string): { rows: HoldingDraft[]; errors: string[] } {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return { rows: [], errors: ["The file is empty."] };
  const header = lines[0].split(",").map((cell) => cell.trim().toLowerCase());
  const tickerAt = header.indexOf("ticker");
  const sharesAt = header.indexOf("shares");
  const costAt = header.findIndex((cell) => cell === "cost_basis" || cell === "costbasis" || cell === "cost");
  const dateAt = header.findIndex((cell) => cell === "purchase_date" || cell === "date" || cell === "opened_at");
  if (tickerAt < 0 || sharesAt < 0 || costAt < 0) {
    return { rows: [], errors: ["Expected a header row with ticker, shares, and cost_basis."] };
  }
  const rows: HoldingDraft[] = [];
  const errors: string[] = [];
  lines.slice(1).forEach((line, index) => {
    const cells = line.split(",").map((cell) => cell.trim());
    const ticker = (cells[tickerAt] ?? "").toUpperCase();
    const shares = Number(cells[sharesAt]);
    const costBasis = Number(cells[costAt]);
    const purchaseDate = dateAt >= 0 ? cells[dateAt] || "" : "";
    if (!/^[A-Z.]{1,6}$/.test(ticker) || !(shares > 0) || !(costBasis >= 0)) {
      errors.push(`Row ${index + 2} could not be read.`);
      return;
    }
    rows.push({ ticker, shares, costBasis, purchaseDate });
  });
  return { rows, errors };
}

export type DividendEvent = { ticker: string; cashPerShare: number; payDate: string };

export function dividendIncome(shares: number, cashPerShare: number): number {
  return shares * cashPerShare;
}

/**
 * Practice books receive simulated cash. Real books record the same income
 * figure but do not invent brokerage cash.
 */
export function settleDividend(
  book: BookState,
  event: DividendEvent,
): { book: BookState; income: number } {
  const position = book.positions.find((item) => item.ticker === event.ticker);
  const income = position ? dividendIncome(position.shares, event.cashPerShare) : 0;
  if (book.kind === "practice" && income !== 0) {
    return { book: { ...book, cash: book.cash + income }, income };
  }
  return { book, income };
}

export function projectAnnualIncome(
  positions: ScopedPosition[],
  annualPerShare: Record<string, number>,
): { ticker: string; income: number }[] {
  return positions
    .map((position) => ({
      ticker: position.ticker,
      income: dividendIncome(position.shares, annualPerShare[position.ticker] ?? 0),
    }))
    .filter((row) => row.income > 0)
    .sort((a, b) => b.income - a.income);
}

export type Insight = {
  id: string;
  tone: "info" | "caution";
  takeaway: string;
  meansForYou: string;
  detail: string;
};

export function buildInsights(input: {
  scopeLabel: string;
  positions: ScopedPosition[];
  quotes: Record<string, Quote>;
  sectorOf: (ticker: string) => string;
  targets?: Record<string, number>;
  earnings?: { ticker: string; when: string }[];
  dividends?: { ticker: string; when: string }[];
  newsLines?: string[];
  asOf?: string;
  history?: number[];
  benchmarkHistory?: number[];
}): Insight[] {
  const insights: Insight[] = [];
  const slices = allocation(input.positions, input.quotes, input.sectorOf);
  const weights = slices.map((slice) => slice.weight);
  const score = diversificationScore(weights);
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  if (input.positions.length === 0) {
    insights.push({
      id: "empty",
      tone: "info",
      takeaway: `${input.scopeLabel} does not have holdings yet, so there is nothing to measure.`,
      meansForYou: "You can start a practice portfolio with fake money, import real holdings, or keep both. The same reports run on whichever you choose.",
      detail: "Concentration, drawdown, dividends, and news impact all read the holdings in the current view.",
    });
    return insights;
  }
  const heavy = slices.find((slice) => slice.weight > 0.25);
  insights.push({
    id: "diversification",
    tone: heavy ? "caution" : "info",
    takeaway: heavy
      ? `${heavy.key} is ${Math.round(heavy.weight * 100)}% of ${input.scopeLabel.toLowerCase()}. A single group that large can dominate results.`
      : `${input.scopeLabel} is spread across ${slices.length} group${slices.length === 1 ? "" : "s"}. The diversification score is ${score} out of 100.`,
    meansForYou: "A score near 0 means one bet is doing all the work. A higher score means results depend on more than one thing. Neither score tells you what to own.",
    detail: `Score = (1 − Herfindahl index) × 100, where the index is the sum of squared weights. Weights: ${slices
      .map((slice) => `${slice.key} ${Math.round(slice.weight * 100)}%`)
      .join(", ")}. This describes the current mix. It is not a target and not advice to trade.`,
  });
  if (input.targets && total > 0) {
    const gaps = Object.entries(input.targets)
      .map(([key, target]) => {
        const current = slices.find((slice) => slice.key === key)?.weight ?? 0;
        const dollars = (target - current) * total;
        return { key, target, current, dollars };
      })
      .filter((gap) => Math.abs(gap.dollars) >= Math.max(50, total * 0.03));
    if (gaps.length > 0) {
      const top = [...gaps].sort((a, b) => Math.abs(b.dollars) - Math.abs(a.dollars))[0];
      const direction = top.dollars > 0 ? "below" : "above";
      insights.push({
        id: "rebalance",
        tone: "info",
        takeaway: `Versus the target weights you saved, ${top.key} is ${direction} that target by about ${usd(Math.abs(top.dollars))}.`,
        meansForYou: "This is the arithmetic gap between the mix you asked to see and the mix you have. It is not a recommendation to buy or sell.",
        detail: gaps
          .map(
            (gap) =>
              `${gap.key}: now ${Math.round(gap.current * 100)}%, target ${Math.round(gap.target * 100)}%, gap ${usd(gap.dollars)}.`,
          )
          .join(" "),
      });
    }
  }
  const asOf = input.asOf ? new Date(input.asOf) : new Date();
  for (const position of input.positions) {
    const quote = input.quotes[position.ticker];
    if (!quote || !(position.avgCost > 0)) continue;
    const loss = quote.price / position.avgCost - 1;
    const opened = position.openedAt ? new Date(position.openedAt) : null;
    const days = opened ? (asOf.getTime() - opened.getTime()) / 864e5 : 999;
    if (loss <= -0.05 && days >= 31) {
      insights.push({
        id: `tlh-${position.ticker}`,
        tone: "info",
        takeaway: `${position.ticker} is about ${Math.abs(Math.round(loss * 100))}% under the recorded cost.`,
        meansForYou:
          "In a taxable account, some people study whether a loss can offset other gains. Practice losses are not tax losses. This is not tax advice.",
        detail: `Unrealized result is ${usd(totalPnl(position, quote))}. The lot is more than 30 days old, so a classroom discussion of wash-sale rules would note that selling and quickly repurchasing a substantially identical security can disallow a loss. Ticq does not tell you to sell.`,
      });
    }
  }
  if (input.earnings && input.earnings.length > 0) {
    insights.push({
      id: "earnings",
      tone: "info",
      takeaway: `Earnings are on the calendar for ${input.earnings.map((event) => event.ticker).join(", ")}.`,
      meansForYou: "A report can move a stock you follow even when the business did not change as much as the price did.",
      detail: input.earnings.map((event) => `${event.ticker} ${event.when}`).join("; "),
    });
  }
  if (input.dividends && input.dividends.length > 0) {
    insights.push({
      id: "dividends",
      tone: "info",
      takeaway: `Cash distributions are scheduled for ${input.dividends.map((event) => event.ticker).join(", ")}.`,
      meansForYou: "Dividends are cash a company pays out. In the practice book they are simulated. In real holdings they are a reminder, not a deposit we can see at your broker.",
      detail: input.dividends.map((event) => `${event.ticker} ${event.when}`).join("; "),
    });
  }
  if (input.newsLines && input.newsLines.length > 0) {
    insights.push({
      id: "news",
      tone: "info",
      takeaway: input.newsLines[0],
      meansForYou: "The figure is an estimate of how today's stories line up with these holdings. Prices can do something else.",
      detail: input.newsLines.join(" "),
    });
  }
  if (input.history && input.history.length > 5) {
    const vol = volatility(dailyReturns(input.history));
    const dd = maxDrawdown(input.history);
    const beta = input.benchmarkHistory
      ? olsBeta(dailyReturns(input.history), dailyReturns(input.benchmarkHistory))
      : null;
    const port = totalReturn(input.history);
    const bench = input.benchmarkHistory ? totalReturn(input.benchmarkHistory) : null;
    insights.push({
      id: "risk",
      tone: "info",
      takeaway: `Over the price history available, ${input.scopeLabel.toLowerCase()} fell about ${Math.abs(Math.round(dd * 100))}% from a high point at the worst moment, and the annualized swing in daily moves is about ${Math.round(vol * 100)}%.`,
      meansForYou: "Bigger swings mean a balance can look very different from one month to the next. That is a description of the path, not a forecast.",
      detail: `Volatility is the sample standard deviation of daily returns × √252. Max drawdown is the worst peak-to-trough decline (${(dd * 100).toFixed(1)}%).${
        beta === null ? "" : ` Beta versus the benchmark series is ${beta.toFixed(2)}.`
      }${bench === null ? "" : ` Period return ${pct(port)} versus benchmark ${pct(bench)}.`} Past movement is not a promise about future movement.`,
    });
  }
  return insights;
}

export type RecapBook = {
  kind: BookKind;
  /** null when it can't be computed from real prices. */
  returnPct: number | null;
  /** Number of holdings in the book; 0 means the book is empty. */
  holdings?: number;
  /** day = only the latest day's prices were available. */
  basis?: "week" | "day";
  movers: { ticker: string; changePct: number }[];
};

export type WeekBar = { close: number };

/**
 * One holding's move over the last 5 trading days from stored daily closes.
 * Falls back to the latest day's change from the quote when there isn't enough history yet.
 */
export function weekMove(
  bars: WeekBar[] | undefined,
  quote?: { price: number; prev_close: number } | null,
): { returnPct: number | null; basis: "week" | "day" | "none"; start: number | null; end: number | null } {
  const closes = (bars ?? []).filter((bar) => bar.close > 0);
  if (closes.length >= 6) {
    const start = closes[closes.length - 6].close;
    const end = closes[closes.length - 1].close;
    return { returnPct: end / start - 1, basis: "week", start, end };
  }
  if (quote && quote.price > 0 && quote.prev_close > 0) return { returnPct: quote.price / quote.prev_close - 1, basis: "day", start: quote.prev_close, end: quote.price };
  return { returnPct: null, basis: "none", start: null, end: null };
}

/** A book's move over the week: today's positions valued at the start and end prices (cash unchanged). */
export function bookWeek(
  kind: BookKind,
  positions: { ticker: string; shares: number }[],
  cash: number,
  bars: Record<string, WeekBar[]>,
  quotes: Record<string, { price: number; prev_close: number } | undefined>,
): RecapBook {
  const held = positions.filter((position) => position.shares !== 0);
  if (!held.length) return { kind, returnPct: null, movers: [], holdings: 0 };
  let startValue = Math.max(0, cash);
  let endValue = Math.max(0, cash);
  let counted = 0;
  let weekCount = 0;
  const movers: { ticker: string; changePct: number }[] = [];
  for (const position of held) {
    const move = weekMove(bars[position.ticker], quotes[position.ticker]);
    if (move.returnPct === null || move.start === null || move.end === null) continue;
    counted++;
    if (move.basis === "week") weekCount++;
    startValue += position.shares * move.start;
    endValue += position.shares * move.end;
    movers.push({ ticker: position.ticker, changePct: move.returnPct });
  }
  return {
    kind,
    returnPct: counted && startValue > 0 ? endValue / startValue - 1 : null,
    movers,
    holdings: held.length,
    basis: weekCount ? "week" : "day",
  };
}

export function buildWeeklyRecap(input: {
  weekLabel: string;
  practice: RecapBook | null;
  real: RecapBook | null;
  events: { title: string; when: string }[];
}): { takeaway: string; meansForYou: string; sections: { label: string; text: string }[]; detail: string } {
  const sections: { label: string; text: string }[] = [];
  for (const book of [input.practice, input.real]) {
    if (!book) continue;
    const label = book.kind === "practice" ? "Practice portfolio" : "Real holdings";
    if (book.holdings === 0) {
      sections.push({ label, text: book.kind === "practice" ? "No holdings in your practice portfolio yet." : "No real holdings added yet." });
      continue;
    }
    if (book.returnPct === null) {
      sections.push({ label, text: label + ": price history isn't available yet, so this week's move can't be shown." });
      continue;
    }
    const movers = [...book.movers].sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct)).slice(0, 3);
    const moverText = movers.length
      ? ` Largest moves: ${movers.map((mover) => `${mover.ticker} ${recapPct(mover.changePct)}`).join(", ")}.`
      : "";
    sections.push({
      label,
      text: `${label} ${book.basis === "day" ? "moved" : "finished the week"} ${recapPct(book.returnPct)}${book.basis === "day" ? " on the latest trading day (a full week of prices isn't stored yet)" : ""}.${moverText}`,
    });
  }
  const names = sections.map((section) => section.label.toLowerCase()).join(" and ");
  const takeaway = sections.length
    ? `Sunday recap for ${input.weekLabel}: ${names} ${sections.length > 1 ? "are" : "is"} summarized below.`
    : `Sunday recap for ${input.weekLabel}: no practice or real holdings are turned on.`;
  const eventText = input.events.length
    ? `Coming up: ${input.events.map((event) => `${event.title} (${event.when})`).join("; ")}.`
    : "No high-importance calendar events are loaded for the coming week.";
  return {
    takeaway,
    meansForYou: "A weekly recap is a look back, not a plan for what to buy. Practice results use fake money. Real results use the holdings you entered.",
    sections,
    detail: `${eventText} ${NOT_ADVICE_SHORT}`,
  };
}

const NOT_ADVICE_SHORT = "Educational only. Not a recommendation and not a guarantee.";

function usd(value: number): string {
  const sign = value < 0 ? "-" : "";
  return `${sign}$${Math.abs(value).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}

/** Percent for the recap: two decimals for moves under 0.1%, and never "-0.0%". */
export function recapPct(value: number): string {
  const digits = Math.abs(value) < 0.001 && value !== 0 ? 2 : 1;
  const text = (value * 100).toFixed(digits);
  if (Number(text) === 0) return "0.0%";
  return `${value > 0 ? "+" : ""}${text}%`;
}

export function pct(value: number): string {
  const sign = value > 0 ? "+" : "";
  return `${sign}${(value * 100).toFixed(1)}%`;
}

export type { Direction };
