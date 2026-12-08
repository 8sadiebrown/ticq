import { olsBeta } from "./portfolio";
import type { BookKind, Direction, Horizon, ScopedPosition } from "./types";

export type FactorId = "market" | "rates" | "oil" | "usd" | "inflation" | "china" | "trade";

export const FACTOR_LABEL: Record<FactorId, string> = {
  market: "the broad stock market",
  rates: "interest rates",
  oil: "oil prices",
  usd: "the US dollar",
  inflation: "inflation surprises",
  china: "China-sensitive demand",
  trade: "tariffs and trade policy",
};

export type Edge = {
  from: string;
  to: string;
  kind: "supplier" | "customer" | "competitor" | "peer" | "index";
  /** Signed fraction of the source move passed to `to`. */
  passThrough: number;
  note: string;
};

export type StorySignal = {
  id: string;
  headline: string;
  takeaway: string;
  meansForYou: string;
  horizon: Horizon;
  direct: { ticker: string; returnShock: number; note: string }[];
  factors: { factor: FactorId; shock: number; note: string }[];
};

export type Betas = Record<string, Partial<Record<FactorId, number>>>;

export function recoverBetas(
  assetReturns: Record<string, number[]>,
  factorReturns: Record<string, number[]>,
): Betas {
  const betas: Betas = {};
  for (const [ticker, series] of Object.entries(assetReturns)) {
    betas[ticker] = {};
    for (const [factor, factorSeries] of Object.entries(factorReturns)) {
      betas[ticker][factor as FactorId] = olsBeta(series, factorSeries);
    }
  }
  return betas;
}

export type ImpactChain = {
  storyId: string;
  headline: string;
  ticker: string;
  books: BookKind[];
  shares: number;
  price: number;
  direction: Direction;
  magnitude: number;
  confidence: number;
  horizon: Horizon;
  estimatedReturn: number;
  estimatedDollar: number;
  channel: "direct" | "relationship" | "factor";
  primaryFactor: FactorId | null;
  takeaway: string;
  meansForYou: string;
  detail: string;
};

export type HoldingRank = {
  ticker: string;
  netDollar: number;
  direction: Direction;
  magnitude: number;
  books: BookKind[];
};

type Path = {
  est: number;
  confidence: number;
  channel: ImpactChain["channel"];
  primaryFactor: FactorId | null;
  plain: string[];
  detail: string[];
};

const BETA_FLOOR = 0.15;

export function analyzeImpact(input: {
  stories: StorySignal[];
  positions: ScopedPosition[];
  edges: Edge[];
  betas: Betas;
  quotes: Record<string, { price: number }>;
  exposureNotes?: Record<string, Partial<Record<FactorId, string>>>;
}): {
  chains: ImpactChain[];
  ranking: HoldingRank[];
  summary: { netDollar: number; helped: number; hurt: number; topFactor: FactorId | null };
} {
  const chains: ImpactChain[] = [];
  for (const story of input.stories) {
    for (const position of input.positions) {
      const price = input.quotes[position.ticker]?.price;
      if (!(price > 0) || !(position.shares > 0)) continue;
      const paths = pathsFor(story, position.ticker, input.edges, input.betas, input.exposureNotes);
      const merged = mergePaths(paths);
      if (!merged) continue;
      const dollar = position.shares * price * merged.est;
      const magnitude = magnitudeFromReturn(merged.est);
      const bookPhrase = bookPhraseFor(position.books);
      const way =
        merged.direction === "positive"
          ? "leans positive"
          : merged.direction === "negative"
            ? "leans negative"
            : "has mixed signals";
      chains.push({
        storyId: story.id,
        headline: story.headline,
        ticker: position.ticker,
        books: position.books,
        shares: position.shares,
        price,
        direction: merged.direction,
        magnitude,
        confidence: merged.confidence,
        horizon: story.horizon,
        estimatedReturn: merged.est,
        estimatedDollar: dollar,
        channel: merged.channel,
        primaryFactor: merged.primaryFactor,
        takeaway: `${story.takeaway} For ${position.ticker}, that ${way}. You hold ${formatShares(position.shares)} shares ${bookPhrase}, so the illustrated exposure is about ${usd(Math.abs(dollar))}.`,
        meansForYou: meansLine(story.meansForYou, position.books),
        detail: [
          ...merged.detail,
          `Estimated return ${(merged.est * 100).toFixed(2)}% × ${formatShares(position.shares)} shares × ${usd(price)} = ${usd(dollar)}.`,
          `Confidence ${Math.round(merged.confidence * 100)}% · horizon ${story.horizon} · channel ${merged.channel}.`,
          "These figures are estimates from the relationship graph and from factor betas fit to return history. They are not a forecast and not advice.",
        ].join(" "),
      });
    }
  }
  const ranking = rankHoldings(chains);
  const netDollar = ranking.reduce((sum, row) => sum + row.netDollar, 0);
  const helped = ranking.filter((row) => row.direction === "positive").length;
  const hurt = ranking.filter((row) => row.direction === "negative").length;
  const factorDollars = new Map<FactorId, number>();
  for (const chain of chains) {
    if (!chain.primaryFactor) continue;
    factorDollars.set(
      chain.primaryFactor,
      (factorDollars.get(chain.primaryFactor) ?? 0) + Math.abs(chain.estimatedDollar),
    );
  }
  let topFactor: FactorId | null = null;
  let top = 0;
  for (const [factor, dollars] of factorDollars) {
    if (dollars > top) {
      top = dollars;
      topFactor = factor;
    }
  }
  return { chains, ranking, summary: { netDollar, helped, hurt, topFactor } };
}

export function portfolioToday(input: {
  scopeLabel: string;
  ranking: HoldingRank[];
  summary: { netDollar: number; helped: number; hurt: number; topFactor: FactorId | null };
}): { takeaway: string; meansForYou: string; lines: string[]; detail: string } {
  if (input.ranking.length === 0) {
    return {
      takeaway: `${input.scopeLabel} has no holdings for today's news to land on.`,
      meansForYou: "Turn on a practice portfolio, import real holdings, or both. The brief follows whichever you keep.",
      lines: [],
      detail: "News impact is computed only for tickers in the selected book.",
    };
  }
  const lead = input.ranking[0];
  const factor = input.summary.topFactor ? FACTOR_LABEL[input.summary.topFactor] : "company-specific news";
  return {
    takeaway: `${input.scopeLabel}: the largest illustrated news exposure is ${lead.ticker} at ${usd(lead.netDollar)}. Across holdings the net illustration is ${usd(input.summary.netDollar)}.`,
    meansForYou:
      "This is a way to see which names in your book sit closest to today's stories. A positive figure is not a promise the stock rises, and a negative figure is not a reason to sell.",
    lines: input.ranking.slice(0, 6).map(
      (row) =>
        `${row.ticker} · ${row.direction} · ${usd(row.netDollar)} · ${bookList(row.books)}`,
    ),
    detail: `${input.summary.helped} holding${input.summary.helped === 1 ? "" : "s"} lean positive and ${input.summary.hurt} lean negative. The factor with the most absolute dollar illustration is ${factor}.`,
  };
}

export type PredictionRow = {
  direction: Direction;
  return1d: number | null;
  return1w: number | null;
};

export function evaluatePredictions(
  rows: PredictionRow[],
  flat = 0.002,
): {
  day: { hits: number; scored: number; accuracy: number | null };
  week: { hits: number; scored: number; accuracy: number | null };
} {
  return {
    day: scoreHorizon(rows.map((row) => ({ direction: row.direction, ret: row.return1d })), flat),
    week: scoreHorizon(rows.map((row) => ({ direction: row.direction, ret: row.return1w })), flat),
  };
}

function scoreHorizon(
  rows: { direction: Direction; ret: number | null }[],
  flat: number,
): { hits: number; scored: number; accuracy: number | null } {
  let hits = 0;
  let scored = 0;
  for (const row of rows) {
    if (row.ret === null || Number.isNaN(row.ret)) continue;
    const outcome = isHit(row.direction, row.ret, flat);
    if (outcome === null) continue;
    scored += 1;
    if (outcome) hits += 1;
  }
  return { hits, scored, accuracy: scored === 0 ? null : hits / scored };
}

/** Mixed calls count only when the later move stays small. Tiny moves are unscored. */
export function isHit(direction: Direction, ret: number, flat = 0.002): boolean | null {
  if (direction === "mixed") return Math.abs(ret) < 0.01;
  if (Math.abs(ret) < flat) return null;
  if (direction === "positive") return ret > 0;
  return ret < 0;
}

export function magnitudeFromReturn(est: number): number {
  return Math.max(1, Math.min(99, Math.round((Math.abs(est) / 0.02) * 100)));
}

function pathsFor(
  story: StorySignal,
  holding: string,
  edges: Edge[],
  betas: Betas,
  notes: Record<string, Partial<Record<FactorId, string>>> | undefined,
): Path[] {
  const paths: Path[] = [];
  const direct = story.direct.find((item) => item.ticker === holding);
  if (direct) {
    paths.push({
      est: direct.returnShock,
      confidence: 0.88,
      channel: "direct",
      primaryFactor: null,
      plain: [direct.note],
      detail: [
        `Direct mention of ${holding}. Modeled price impact ${(direct.returnShock * 100).toFixed(2)}%.`,
      ],
    });
  }
  const queue: { ticker: string; est: number; depth: number; plain: string[]; detail: string[] }[] =
    story.direct.map((item) => ({
      ticker: item.ticker,
      est: item.returnShock,
      depth: 0,
      plain: [item.note],
      detail: [`Start at ${item.ticker}: modeled move ${(item.returnShock * 100).toFixed(2)}%.`],
    }));
  const seen = new Set<string>();
  while (queue.length > 0) {
    const node = queue.shift();
    if (!node) break;
    const key = `${node.ticker}:${node.depth}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (node.depth > 0 && node.ticker === holding) {
      paths.push({
        est: node.est,
        confidence: node.depth >= 2 ? 0.44 : 0.62,
        channel: "relationship",
        primaryFactor: null,
        plain: node.plain,
        detail: node.detail,
      });
      continue;
    }
    if (node.depth >= 2) continue;
    for (const edge of edges) {
      if (edge.from !== node.ticker) continue;
      const est = node.est * edge.passThrough;
      if (Math.abs(est) < 0.001) continue;
      queue.push({
        ticker: edge.to,
        est,
        depth: node.depth + 1,
        plain: [...node.plain, edge.note],
        detail: [
          ...node.detail,
          `${edge.kind} link ${edge.from} → ${edge.to}, pass-through ${(edge.passThrough * 100).toFixed(0)}%, path move ${(est * 100).toFixed(2)}%. ${edge.note}`,
        ],
      });
    }
  }
  for (const shock of story.factors) {
    const beta = betas[holding]?.[shock.factor];
    if (beta === undefined || Math.abs(beta) < BETA_FLOOR) continue;
    const est = shock.shock * beta;
    const note =
      notes?.[holding]?.[shock.factor] ??
      `${holding} has historically moved with ${FACTOR_LABEL[shock.factor]}.`;
    paths.push({
      est,
      confidence: Math.abs(beta) >= 0.4 ? 0.74 : 0.5,
      channel: "factor",
      primaryFactor: shock.factor,
      plain: [shock.note, note],
      detail: [
        `Beta of ${holding} to ${shock.factor} is ${beta.toFixed(2)}, from covariance of daily returns divided by the factor's variance.`,
        `Factor move ${(shock.shock * 100).toFixed(2)}% × beta ${beta.toFixed(2)} = ${(est * 100).toFixed(2)}%.`,
      ],
    });
  }
  return paths;
}

function mergePaths(paths: Path[]): (Path & { direction: Direction }) | null {
  if (paths.length === 0) return null;
  const primary = [...paths].sort((a, b) => Math.abs(b.est) - Math.abs(a.est))[0];
  const extra = paths.filter((path) => path !== primary);
  const conflict = extra.some(
    (path) => Math.sign(path.est) !== Math.sign(primary.est) && Math.abs(path.est) > Math.abs(primary.est) * 0.4,
  );
  const est = conflict ? paths.reduce((sum, path) => sum + path.est, 0) : primary.est;
  const direction: Direction = conflict
    ? "mixed"
    : est > 0.0005
      ? "positive"
      : est < -0.0005
        ? "negative"
        : "mixed";
  const confidence = Math.min(0.93, primary.confidence + (extra.length > 0 && !conflict ? 0.05 : 0));
  return {
    ...primary,
    est,
    confidence,
    direction,
    plain: paths.flatMap((path) => path.plain),
    detail: paths.flatMap((path) => path.detail),
  };
}

function meansLine(storyLine: string, books: BookKind[]): string {
  const book =
    books.length > 1
      ? "Part of this position is practice money and part is a real holding you entered. The dollar figure scales with the combined share count."
      : books[0] === "practice"
        ? "This position is in the practice portfolio, so the dollars are simulated. The size still shows how much a move like this would matter."
        : "This position is in the real holdings you entered. The dollar figure is an illustration of exposure, not a forecast of profit or loss.";
  return `${storyLine} ${book}`;
}

function bookPhraseFor(books: BookKind[]): string {
  if (books.length > 1) return "across practice and real books";
  if (books[0] === "practice") return "in your practice portfolio";
  return "in your real holdings";
}

function bookList(books: BookKind[]): string {
  return books.map((book) => (book === "practice" ? "practice" : "real")).join("+");
}

function formatShares(shares: number): string {
  return Number.isInteger(shares) ? String(shares) : shares.toFixed(2);
}

function usd(value: number): string {
  const sign = value < 0 ? "-" : "";
  return `${sign}$${Math.abs(value).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}

export function rankHoldings(chains: ImpactChain[]): HoldingRank[] {
  const map = new Map<string, { net: number; pos: number; neg: number; books: BookKind[]; mag: number }>();
  for (const chain of chains) {
    const row = map.get(chain.ticker) ?? { net: 0, pos: 0, neg: 0, books: chain.books, mag: 0 };
    row.net += chain.estimatedDollar;
    row.mag = Math.max(row.mag, chain.magnitude);
    if (chain.estimatedDollar > 0) row.pos += chain.estimatedDollar;
    if (chain.estimatedDollar < 0) row.neg += Math.abs(chain.estimatedDollar);
    row.books = chain.books;
    map.set(chain.ticker, row);
  }
  return [...map.entries()]
    .map(([ticker, row]) => {
      const direction: Direction =
        row.pos > 0 && row.neg > row.pos * 0.4 && row.pos > row.neg * 0.4
          ? "mixed"
          : row.net >= 0
            ? "positive"
            : "negative";
      return { ticker, netDollar: row.net, direction, magnitude: row.mag, books: row.books };
    })
    .sort((a, b) => Math.abs(b.netDollar) - Math.abs(a.netDollar));
}

export type LlmImpactDraft = { takeaway: string; steps: string[] };

export function parseImpactLlm(text: string): LlmImpactDraft | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as { takeaway?: unknown; steps?: unknown };
    if (typeof parsed.takeaway !== "string" || !Array.isArray(parsed.steps)) return null;
    const steps = parsed.steps.filter((step): step is string => typeof step === "string");
    if (!parsed.takeaway.trim() || steps.length === 0) return null;
    return { takeaway: parsed.takeaway.trim(), steps };
  } catch {
    return null;
  }
}

export function applyLlmWording(chain: ImpactChain, draft: LlmImpactDraft | null): ImpactChain {
  if (!draft) return chain;
  return {
    ...chain,
    takeaway: draft.takeaway,
    detail: `${draft.steps.join(" ")} ${chain.detail}`,
  };
}
