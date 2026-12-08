/**
 * Pure helpers for SEC EDGAR data: the ticker map, the submissions list, XBRL company facts and the sections of a
 * 10-K or 10-Q. No network here, so every rule is testable with small fixtures.
 */

export type TickerEntry = { cik: number; ticker: string; name: string };

export function padCik(cik: number | string): string {
  return String(cik).replace(/\D/g, "").padStart(10, "0");
}

/** SEC's company_tickers.json: {"0": {"cik_str": 320193, "ticker": "AAPL", "title": "Apple Inc."}, ...}. */
export function parseTickerMap(json: unknown): TickerEntry[] {
  if (!json || typeof json !== "object") return [];
  const out: TickerEntry[] = [];
  for (const row of Object.values(json as Record<string, unknown>)) {
    const item = row as { cik_str?: unknown; ticker?: unknown; title?: unknown };
    const cik = Number(item.cik_str);
    if (!Number.isFinite(cik) || cik <= 0 || typeof item.ticker !== "string" || typeof item.title !== "string") continue;
    out.push({ cik, ticker: item.ticker.toUpperCase(), name: item.title });
  }
  return out;
}

/** SEC writes share classes with a dash (BRK-B); quotes often use a dot (BRK.B). */
export function secTicker(ticker: string): string {
  return ticker.trim().toUpperCase().replace(/\./g, "-");
}

const STOP = /\b(inc|corp|corporation|co|company|ltd|plc|holdings?|group|the|class [a-z])\b\.?/g;

function plain(text: string): string {
  return text.toLowerCase().replace(/[.,'’&]/g, " ").replace(STOP, " ").replace(/\s+/g, " ").trim();
}

/** Ranks by exact ticker, then ticker prefix, then a name that starts with the query, then any name word match. */
export function searchCompanies(entries: TickerEntry[], query: string, limit = 12): TickerEntry[] {
  const q = query.trim();
  if (!q) return [];
  const upper = secTicker(q);
  const words = plain(q);
  const scored: { entry: TickerEntry; score: number }[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    let score = 0;
    const name = plain(entry.name);
    if (entry.ticker === upper) score = 100;
    else if (words && name === words) score = 90;
    else if (upper.length >= 2 && entry.ticker.startsWith(upper)) score = 60 - entry.ticker.length;
    else if (words && name.startsWith(words)) score = 50;
    else if (words.length >= 3 && name.split(" ").some((word) => word.startsWith(words))) score = 30;
    else if (words.length >= 4 && name.includes(words)) score = 20;
    if (score > 0) scored.push({ entry, score });
  }
  scored.sort((a, b) => b.score - a.score || a.entry.ticker.length - b.entry.ticker.length || a.entry.ticker.localeCompare(b.entry.ticker));
  const out: TickerEntry[] = [];
  for (const { entry } of scored) {
    // One row per company: SEC lists each share class and some preferreds separately.
    const key = `${entry.cik}`;
    if (seen.has(key) && entry.ticker !== upper) continue;
    seen.add(key);
    out.push(entry);
    if (out.length >= limit) break;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Submissions (data.sec.gov/submissions/CIK##########.json)

export const FILING_FORMS = ["10-K", "10-Q", "8-K", "DEF 14A", "20-F", "40-F", "10-K/A", "10-Q/A"] as const;

export type Filing = {
  form: string;
  accession: string;
  filed: string;
  reportDate: string;
  primaryDoc: string;
  description: string;
  items: string;
  url: string;
  indexUrl: string;
};

export type Submissions = { cik: number; name: string; tickers: string[]; sic: string; sicDescription: string; fiscalYearEnd: string; filings: Filing[] };

export function filingUrls(cik: number, accession: string, primaryDoc: string): { url: string; indexUrl: string } {
  const folder = `https://www.sec.gov/Archives/edgar/data/${cik}/${accession.replace(/-/g, "")}`;
  return { url: primaryDoc ? `${folder}/${primaryDoc}` : `${folder}/${accession}-index.htm`, indexUrl: `${folder}/${accession}-index.htm` };
}

export function parseSubmissions(json: unknown, keep = 40): Submissions | null {
  if (!json || typeof json !== "object") return null;
  const body = json as { cik?: unknown; name?: unknown; tickers?: unknown; sic?: unknown; sicDescription?: unknown; fiscalYearEnd?: unknown; filings?: { recent?: Record<string, unknown[]> } };
  const cik = Number(body.cik);
  const recent = body.filings?.recent;
  if (!Number.isFinite(cik) || !recent || !Array.isArray(recent.accessionNumber)) return null;
  const at = (key: string, index: number) => {
    const list = recent[key];
    return Array.isArray(list) && typeof list[index] === "string" ? (list[index] as string) : "";
  };
  const wanted = new Set<string>(FILING_FORMS);
  const filings: Filing[] = [];
  for (let index = 0; index < recent.accessionNumber.length && filings.length < keep; index++) {
    const form = at("form", index);
    if (!wanted.has(form)) continue;
    const accession = at("accessionNumber", index);
    const primaryDoc = at("primaryDocument", index);
    filings.push({
      form,
      accession,
      filed: at("filingDate", index),
      reportDate: at("reportDate", index),
      primaryDoc,
      description: at("primaryDocDescription", index),
      items: at("items", index),
      ...filingUrls(cik, accession, primaryDoc),
    });
  }
  return {
    cik,
    name: typeof body.name === "string" ? body.name : "",
    tickers: Array.isArray(body.tickers) ? body.tickers.filter((t): t is string => typeof t === "string") : [],
    sic: typeof body.sic === "string" ? body.sic : "",
    sicDescription: typeof body.sicDescription === "string" ? body.sicDescription : "",
    fiscalYearEnd: typeof body.fiscalYearEnd === "string" ? body.fiscalYearEnd : "",
    filings,
  };
}

const ITEM_NAMES: Record<string, string> = {
  "1.01": "a major agreement",
  "1.02": "an ended agreement",
  "2.01": "a completed deal",
  "2.02": "quarterly results",
  "2.03": "new debt",
  "2.05": "restructuring costs",
  "2.06": "an impairment",
  "3.01": "a listing notice",
  "4.01": "an auditor change",
  "4.02": "restated results",
  "5.02": "leadership changes",
  "5.03": "bylaw changes",
  "5.07": "shareholder vote results",
  "7.01": "an investor update",
  "8.01": "other news",
};

/** "10-K: the annual report" style explanation for each form, and what an 8-K was about from its item numbers. */
export function formExplainer(form: string, items = ""): string {
  if (form.startsWith("10-K")) return "Annual report: the full-year results, the business, and the risks, checked by an auditor.";
  if (form.startsWith("10-Q")) return "Quarterly report: three months of results. Not audited, but reviewed.";
  if (form === "8-K") {
    const named = items.split(",").map((item) => ITEM_NAMES[item.trim()]).filter(Boolean);
    return named.length ? `Event report about ${[...new Set(named)].join(", ")}.` : "Event report: something important happened between quarterly reports.";
  }
  if (form === "DEF 14A") return "Proxy statement: what shareholders vote on, including how much the executives are paid.";
  if (form === "20-F" || form === "40-F") return "Annual report from a company based outside the US.";
  return "SEC filing.";
}

// ---------------------------------------------------------------------------------------------------------------
// XBRL company facts (data.sec.gov/api/xbrl/companyfacts/CIK##########.json)

type Fact = { start?: string; end: string; val: number; accn: string; fy?: number; fp?: string; form: string; filed: string };
type Facts = Record<string, Record<string, { units?: Record<string, Fact[]> }>>;

export type MetricId = "revenue" | "netIncome" | "eps" | "operatingCashFlow" | "freeCashFlow" | "grossMargin" | "operatingMargin" | "cash" | "debt" | "dilutedShares";

export type Unit = "usd" | "eps" | "pct" | "shares";

export type MetricRow = {
  id: MetricId;
  label: string;
  unit: Unit;
  annual: (number | null)[];
  annualYoy: (number | null)[];
  quarterly: (number | null)[];
  quarterlyYoy: (number | null)[];
  /** The XBRL tags the numbers came from (companies use different ones, and change them over time). */
  tags: string[];
  explain: string;
  lookFor: string;
};

export type Period = { end: string; start: string | null; label: string };

export type Financials = {
  name: string;
  annual: Period[];
  quarterly: Period[];
  rows: MetricRow[];
  sharesOutstanding: { value: number; asOf: string } | null;
  currency: "USD";
};

const DAY = 86_400_000;
const days = (start: string, end: string) => Math.round((Date.parse(end) - Date.parse(start)) / DAY);

const CONCEPTS = {
  revenue: ["Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "RevenueFromContractWithCustomerIncludingAssessedTax", "SalesRevenueNet", "SalesRevenueGoodsNet", "RevenuesNetOfInterestExpense"],
  netIncome: ["NetIncomeLoss", "NetIncomeLossAvailableToCommonStockholdersBasic", "ProfitLoss"],
  eps: ["EarningsPerShareDiluted", "EarningsPerShareBasicAndDiluted", "EarningsPerShareBasic"],
  operatingCashFlow: ["NetCashProvidedByUsedInOperatingActivities", "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"],
  capex: ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets", "PaymentsToAcquirePropertyPlantAndEquipmentAndIntangibleAssets"],
  grossProfit: ["GrossProfit"],
  costOfRevenue: ["CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold"],
  operatingIncome: ["OperatingIncomeLoss"],
  cash: ["CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents", "Cash"],
  debtTotal: ["LongTermDebt", "DebtLongtermAndShorttermCombinedAmount"],
  debtNoncurrent: ["LongTermDebtNoncurrent", "LongTermDebtAndCapitalLeaseObligations"],
  debtCurrent: ["LongTermDebtCurrent", "DebtCurrent", "LongTermDebtAndCapitalLeaseObligationsCurrent"],
  shortTerm: ["CommercialPaper", "ShortTermBorrowings"],
  dilutedShares: ["WeightedAverageNumberOfDilutedSharesOutstanding", "WeightedAverageNumberOfShareOutstandingBasicAndDiluted", "WeightedAverageNumberOfSharesOutstandingBasic"],
} as const;

type Point = { start: string | null; end: string; val: number; filed: string; tag: string };
type Series = Map<string, Point>;

function factsFor(facts: Facts, tag: string, unit: string): Fact[] {
  const list = facts["us-gaap"]?.[tag]?.units?.[unit];
  return Array.isArray(list) ? list.filter((fact) => typeof fact.val === "number" && typeof fact.end === "string") : [];
}

/**
 * One value per period, merged across tags in priority order: a company that moved from "Revenues" to
 * "RevenueFromContractWithCustomerExcludingAssessedTax" still gets every year. The latest filing wins for a
 * period, so restated numbers replace the originals.
 */
function series(facts: Facts, tags: readonly string[], unit: string, kind: "annual" | "quarter" | "ytd9" | "instant"): Series {
  const out: Series = new Map();
  for (const tag of tags) {
    const best: Series = new Map();
    for (const fact of factsFor(facts, tag, unit)) {
      if (!/^(10-K|10-Q|20-F|40-F)/.test(fact.form)) continue;
      if (kind === "instant") {
        if (fact.start) continue;
      } else {
        if (!fact.start) continue;
        const length = days(fact.start, fact.end);
        if (kind === "annual" && (length < 340 || length > 380)) continue;
        if (kind === "quarter" && (length < 80 || length > 100)) continue;
        if (kind === "ytd9" && (length < 260 || length > 285)) continue;
      }
      const key = kind === "instant" ? fact.end : `${fact.start}|${fact.end}`;
      const prior = best.get(key);
      if (!prior || fact.filed > prior.filed) best.set(key, { start: fact.start ?? null, end: fact.end, val: fact.val, filed: fact.filed, tag });
    }
    for (const [key, point] of best) {
      // Periods are matched by end date; an earlier (higher priority) tag keeps its value.
      const endKey = kind === "instant" ? key : point.end;
      if (![...out.values()].some((existing) => existing.end === endKey)) out.set(endKey, point);
    }
  }
  return out;
}

/** Adds the fourth quarter, which only appears inside the annual report: full year minus the first nine months. */
function withQ4(quarters: Series, annual: Series, ytd9: Series): Series {
  const out = new Map(quarters);
  for (const year of annual.values()) {
    if (!year.start || out.has(year.end)) continue;
    const nine = [...ytd9.values()].find((point) => point.start === year.start && Date.parse(point.end) < Date.parse(year.end));
    if (!nine) continue;
    const start = new Date(Date.parse(nine.end) + DAY).toISOString().slice(0, 10);
    if (days(start, year.end) < 80 || days(start, year.end) > 100) continue;
    const derived = year.val - nine.val;
    // A restated annual figure next to an unrestated nine-month figure gives a nonsense quarter (Clearfield's
    // restated FY2024 leaves a fourth quarter of $5.6M revenue with a 135% gross margin). Skip those.
    if (nine.val > 0 && derived > 0 && derived / nine.val < 0.08) continue;
    out.set(year.end, { start, end: year.end, val: derived, filed: year.filed, tag: year.tag });
  }
  return out;
}

function near(series: Series, end: string, toleranceDays = 12): Point | undefined {
  const direct = series.get(end);
  if (direct) return direct;
  const target = Date.parse(end);
  for (const point of series.values()) if (Math.abs(Date.parse(point.end) - target) <= toleranceDays * DAY) return point;
  return undefined;
}

function yearBefore(end: string): string {
  return new Date(Date.parse(end) - 364 * DAY).toISOString().slice(0, 10);
}

function growth(now: number | null, before: number | null): number | null {
  if (now === null || before === null || before === 0) return null;
  // A change between a loss and a profit has no meaningful percentage.
  if (before < 0 || now < 0) return null;
  return now / before - 1;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function periodLabel(end: string, kind: "annual" | "quarter", start?: string | null): string {
  const [year, month] = end.split("-").map(Number);
  if (kind === "annual") return `FY${year}`;
  void start;
  return `${MONTHS[month - 1]} ${year} qtr`;
}

const EXPLAIN: Record<MetricId, { label: string; unit: Unit; explain: string; lookFor: string }> = {
  revenue: { label: "Revenue", unit: "usd", explain: "All the money the company took in from selling its products and services.", lookFor: "Steady growth over several years. A sudden jump or drop is worth reading about in the annual report." },
  netIncome: { label: "Net income", unit: "usd", explain: "Profit left after every cost, interest payment and tax.", lookFor: "Whether it is positive and growing roughly with revenue. One-time items can swing a single year." },
  eps: { label: "Earnings per share (diluted)", unit: "eps", explain: "Net income divided by the number of shares, counting stock that could be issued.", lookFor: "A rising EPS. If net income grows but EPS doesn't, new shares may be spreading the profit thinner." },
  operatingCashFlow: { label: "Operating cash flow", unit: "usd", explain: "Cash the day-to-day business actually brought in.", lookFor: "Cash flow near or above net income. Profits that never turn into cash are worth a closer look." },
  freeCashFlow: { label: "Free cash flow", unit: "usd", explain: "Operating cash flow minus spending on buildings and equipment. Ticq works it out from the two reported figures.", lookFor: "Positive and steady. It pays for dividends, buybacks and debt without borrowing." },
  grossMargin: { label: "Gross margin", unit: "pct", explain: "The share of each sales dollar left after the direct cost of what was sold.", lookFor: "A stable or rising margin. A falling one can mean higher costs or price pressure." },
  operatingMargin: { label: "Operating margin", unit: "pct", explain: "The share of each sales dollar left after running the business, before interest and taxes.", lookFor: "How it compares with past years and with similar companies. Rising margins mean the business is getting more efficient." },
  cash: { label: "Cash", unit: "usd", explain: "Cash and near-cash on hand at the end of the period.", lookFor: "Compare it with debt. Plenty of cash gives a company room in a bad year." },
  debt: { label: "Total debt", unit: "usd", explain: "Borrowed money the company owes (long- and short-term borrowings, not leases).", lookFor: "Debt that grows much faster than revenue or cash flow, or that is large next to cash." },
  dilutedShares: { label: "Share count (diluted)", unit: "shares", explain: "The average number of shares, counting stock that could be issued.", lookFor: "A rising count means each share owns a smaller slice (dilution). A falling count usually means buybacks." },
};

function row(id: MetricId, annualVals: (number | null)[], annualPrev: (number | null)[], quarterVals: (number | null)[], quarterPrev: (number | null)[], tags: string[], ratio = false): MetricRow {
  const yoy = (now: (number | null)[], before: (number | null)[]) =>
    now.map((value, index) => (ratio ? (value === null || before[index] == null ? null : value - (before[index] as number)) : growth(value, before[index] ?? null)));
  return { id, ...EXPLAIN[id], annual: annualVals, annualYoy: yoy(annualVals, annualPrev), quarterly: quarterVals, quarterlyYoy: yoy(quarterVals, quarterPrev), tags: [...new Set(tags)] };
}

/** Builds the key financials table: the last `years` fiscal years and `quarters` quarters, with year-over-year changes. */
export function buildFinancials(json: unknown, options: { years?: number; quarters?: number } = {}): Financials | null {
  if (!json || typeof json !== "object") return null;
  const body = json as { entityName?: unknown; facts?: Facts };
  const facts = body.facts;
  if (!facts || !facts["us-gaap"]) return null;
  const years = options.years ?? 5;
  const quarterCount = options.quarters ?? 5;

  const annualOf = (tags: readonly string[], unit = "USD") => series(facts, tags, unit, "annual");
  const quarterOf = (tags: readonly string[], unit = "USD", q4 = true) => {
    const quarters = series(facts, tags, unit, "quarter");
    return q4 ? withQ4(quarters, annualOf(tags, unit), series(facts, tags, unit, "ytd9")) : quarters;
  };
  const instantOf = (tags: readonly string[], unit = "USD") => series(facts, tags, unit, "instant");

  const revenueA = annualOf(CONCEPTS.revenue);
  const incomeA = annualOf(CONCEPTS.netIncome);
  const anchorA = revenueA.size ? revenueA : incomeA;
  const annualEnds = [...anchorA.values()].map((point) => point.end).sort().slice(-years);
  if (!annualEnds.length) return null;
  const revenueQ = quarterOf(CONCEPTS.revenue);
  const incomeQ = quarterOf(CONCEPTS.netIncome);
  const anchorQ = revenueQ.size ? revenueQ : incomeQ;
  const quarterEnds = [...anchorQ.values()].map((point) => point.end).sort().slice(-quarterCount);

  const pick = (s: Series, ends: string[]) => ends.map((end) => near(s, end)?.val ?? null);
  const prevEnds = (ends: string[]) => ends.map(yearBefore);
  const tagsOf = (...list: Series[]) => list.flatMap((s) => [...s.values()].map((point) => point.tag));

  const rows: MetricRow[] = [];
  const flow = (id: MetricId, tags: readonly string[], unit = "USD", quarterly = true) => {
    const a = annualOf(tags, unit);
    const q = quarterly ? quarterOf(tags, unit, unit === "USD") : new Map<string, Point>();
    if (!a.size && !q.size) return;
    rows.push(row(id, pick(a, annualEnds), pick(a, prevEnds(annualEnds)), quarterly ? pick(q, quarterEnds) : quarterEnds.map(() => null), quarterly ? pick(q, prevEnds(quarterEnds)) : quarterEnds.map(() => null), tagsOf(a, q)));
  };
  flow("revenue", CONCEPTS.revenue);
  flow("netIncome", CONCEPTS.netIncome);
  flow("eps", CONCEPTS.eps, "USD/shares");
  flow("operatingCashFlow", CONCEPTS.operatingCashFlow, "USD", false);

  // Free cash flow = operating cash flow - capital spending (annual: cash flow statements in 10-Qs are year-to-date).
  const ocf = annualOf(CONCEPTS.operatingCashFlow);
  const capex = annualOf(CONCEPTS.capex);
  if (ocf.size && capex.size) {
    const fcf = (ends: string[]) => ends.map((end) => {
      const a = near(ocf, end)?.val;
      const b = near(capex, end)?.val;
      return a === undefined || b === undefined ? null : a - b;
    });
    rows.push(row("freeCashFlow", fcf(annualEnds), fcf(prevEnds(annualEnds)), quarterEnds.map(() => null), quarterEnds.map(() => null), tagsOf(ocf, capex)));
  }

  // Margins, in percentage points of revenue; YoY is the change in points.
  const margin = (id: MetricId, numerA: Series, numerQ: Series, tags: string[]) => {
    const calc = (numer: Series, denom: Series, ends: string[]) => ends.map((end) => {
      const n = near(numer, end)?.val;
      const d = near(denom, end)?.val;
      return n === undefined || d === undefined || d <= 0 ? null : (n / d) * 100;
    });
    const a = calc(numerA, revenueA, annualEnds);
    if (a.every((value) => value === null)) return;
    rows.push(row(id, a, calc(numerA, revenueA, prevEnds(annualEnds)), calc(numerQ, revenueQ, quarterEnds), calc(numerQ, revenueQ, prevEnds(quarterEnds)), tags, true));
  };
  let grossA = annualOf(CONCEPTS.grossProfit);
  let grossQ = quarterOf(CONCEPTS.grossProfit);
  if (!grossA.size) {
    // No gross profit tag: revenue minus cost of revenue.
    const costA = annualOf(CONCEPTS.costOfRevenue);
    const costQ = quarterOf(CONCEPTS.costOfRevenue);
    const diff = (rev: Series, cost: Series): Series => new Map([...rev].flatMap(([key, point]) => {
      const c = near(cost, point.end);
      return c ? [[key, { ...point, val: point.val - c.val, tag: `${point.tag} - ${c.tag}` }]] : [];
    }));
    grossA = diff(revenueA, costA);
    grossQ = diff(revenueQ, costQ);
  }
  if (revenueA.size) {
    margin("grossMargin", grossA, grossQ, tagsOf(grossA));
    const opA = annualOf(CONCEPTS.operatingIncome);
    margin("operatingMargin", opA, quarterOf(CONCEPTS.operatingIncome), tagsOf(opA));
  }

  // Balance sheet (point-in-time) values at each period end.
  const cash = instantOf(CONCEPTS.cash);
  if (cash.size) rows.push(row("cash", pick(cash, annualEnds), pick(cash, prevEnds(annualEnds)), pick(cash, quarterEnds), pick(cash, prevEnds(quarterEnds)), tagsOf(cash)));
  const total = instantOf(CONCEPTS.debtTotal);
  const noncurrent = instantOf(CONCEPTS.debtNoncurrent);
  const current = instantOf(CONCEPTS.debtCurrent);
  const shortTerm = instantOf(CONCEPTS.shortTerm);
  if (total.size || noncurrent.size) {
    const debtAt = (end: string) => {
      const base = near(total, end, 3)?.val ?? (near(noncurrent, end, 3) ? (near(noncurrent, end, 3)!.val + (near(current, end, 3)?.val ?? 0)) : undefined);
      return base === undefined ? null : base + (near(shortTerm, end, 3)?.val ?? 0);
    };
    const debt = (ends: string[]) => ends.map(debtAt);
    rows.push(row("debt", debt(annualEnds), debt(prevEnds(annualEnds)), debt(quarterEnds), debt(prevEnds(quarterEnds)), tagsOf(total.size ? total : noncurrent, current, shortTerm)));
  }
  flow("dilutedShares", CONCEPTS.dilutedShares, "shares");

  const dei = facts.dei?.EntityCommonStockSharesOutstanding?.units?.shares ?? [];
  let sharesOutstanding: Financials["sharesOutstanding"] = null;
  if (dei.length) {
    // Several share classes report on the same date; add them up for the latest date.
    const latest = dei.reduce((max, fact) => (fact.end > max ? fact.end : max), "");
    const latestFiled = dei.filter((fact) => fact.end === latest).reduce((max, fact) => (fact.filed > max ? fact.filed : max), "");
    const value = dei.filter((fact) => fact.end === latest && fact.filed === latestFiled).reduce((sum, fact) => sum + fact.val, 0);
    if (value > 0) sharesOutstanding = { value, asOf: latest };
  }

  const startOf = (s: Series, end: string) => near(s, end)?.start ?? null;
  return {
    name: typeof body.entityName === "string" ? body.entityName : "",
    annual: annualEnds.map((end) => ({ end, start: startOf(anchorA, end), label: periodLabel(end, "annual") })),
    quarterly: quarterEnds.map((end) => ({ end, start: startOf(anchorQ, end), label: periodLabel(end, "quarter") })),
    rows,
    sharesOutstanding,
    currency: "USD",
  };
}

/** "$391.0B", "$-1.2M", "45.2%", "$6.08", "15.1B shares". */
export function formatValue(value: number | null, unit: Unit): string {
  if (value === null || !Number.isFinite(value)) return "—";
  if (unit === "pct") return `${value.toFixed(1)}%`;
  if (unit === "eps") return `${value < 0 ? "-" : ""}$${Math.abs(value).toFixed(2)}`;
  const abs = Math.abs(value);
  const [div, suffix] = abs >= 1e12 ? [1e12, "T"] : abs >= 1e9 ? [1e9, "B"] : abs >= 1e6 ? [1e6, "M"] : abs >= 1e3 ? [1e3, "K"] : [1, ""];
  const text = `${(abs / div).toFixed(abs / div >= 100 ? 0 : 1)}${suffix}`;
  if (unit === "shares") return `${value < 0 ? "-" : ""}${text}`;
  return `${value < 0 ? "-" : ""}$${text}`;
}

export function formatChange(change: number | null, unit: Unit): string {
  if (change === null || !Number.isFinite(change)) return "";
  if (unit === "pct") return `${change >= 0 ? "+" : ""}${change.toFixed(1)} pts`;
  return `${change >= 0 ? "+" : ""}${(change * 100).toFixed(1)}%`;
}

// ---------------------------------------------------------------------------------------------------------------
// Filing sections

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", mdash: "—", ndash: "–", hellip: "…", bull: "•", reg: "®", trade: "™", copy: "©" };

/** Readable text from filing HTML: hidden XBRL headers, scripts and styles dropped, blocks on their own lines. */
export function htmlToText(html: string): string {
  let text = html
    .replace(/<ix:header[\s\S]*?<\/ix:header>/gi, " ")
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<div[^>]*display:\s*none[^>]*>[\s\S]*?<\/div>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6]|table|section)>/gi, "\n")
    .replace(/<\/t[dh]>/gi, " ")
    .replace(/<[^>]+>/g, "");
  text = text.replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code))).replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16))).replace(/&([a-z]+);/gi, (match, name: string) => ENTITIES[name.toLowerCase()] ?? match);
  return text.replace(/[ \t\u00a0\u2002\u2003\u2009]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export type SectionId = "business" | "risks" | "mdna";

const SEP = "\\s*[.:\\-–—]?\\s*";
const SECTION_RULES: Record<"10-K" | "10-Q", { id: SectionId; start: RegExp; end: RegExp }[]> = {
  "10-K": [
    { id: "business", start: new RegExp(`^\\s*item\\s*1${SEP}business\\b`, "gim"), end: new RegExp(`^\\s*item\\s*(1a|1b|2)\\b`, "im") },
    { id: "risks", start: new RegExp(`^\\s*item\\s*1a${SEP}risk\\s+factors`, "gim"), end: new RegExp(`^\\s*item\\s*(1b|1c|2)\\b`, "im") },
    { id: "mdna", start: new RegExp(`^\\s*item\\s*7${SEP}management[’']?s\\s+discussion`, "gim"), end: new RegExp(`^\\s*item\\s*(7a|8)\\b`, "im") },
  ],
  "10-Q": [
    { id: "mdna", start: new RegExp(`^\\s*item\\s*2${SEP}management[’']?s\\s+discussion`, "gim"), end: new RegExp(`^\\s*item\\s*(3|4)\\b`, "im") },
    { id: "risks", start: new RegExp(`^\\s*item\\s*1a${SEP}risk\\s+factors`, "gim"), end: new RegExp(`^\\s*item\\s*(2|3|4|5|6)\\b`, "im") },
  ],
};

export const SECTION_TITLE: Record<SectionId, string> = { business: "The business", risks: "Risk factors", mdna: "Management's discussion of results" };

/**
 * Finds each section by its "Item" heading. The table of contents repeats every heading, so the occurrence with
 * the longest body before the next item wins.
 */
export function extractSections(text: string, form: string, maxChars = 24_000): Partial<Record<SectionId, string>> {
  const rules = SECTION_RULES[form.startsWith("10-Q") ? "10-Q" : "10-K"];
  const out: Partial<Record<SectionId, string>> = {};
  for (const rule of rules) {
    let best = "";
    rule.start.lastIndex = 0;
    for (const match of text.matchAll(rule.start)) {
      const from = (match.index ?? 0) + match[0].length;
      const rest = text.slice(from);
      const end = rest.search(rule.end);
      const body = (end < 0 ? rest.slice(0, 200_000) : rest.slice(0, end)).trim();
      if (body.length > best.length) best = body;
    }
    // A heading with almost nothing under it is a pointer ("see the annual report"), not a section.
    if (best.length >= 400) out[rule.id] = best.slice(0, maxChars);
  }
  return out;
}

/** The first few substantive paragraphs: the fallback shown when there is no plain-English summary. */
export function excerpt(section: string, maxChars = 900): string {
  const boilerplate = /forward-looking|private securities litigation reform act/i;
  const paragraphs = section.split(/\n+/).map((line) => line.trim()).filter((line) => line.length >= 80 && /[.:]$/.test(line) && !/^table of contents$/i.test(line) && !boilerplate.test(line));
  let out = "";
  for (const paragraph of paragraphs) {
    if (out.length + paragraph.length > maxChars) {
      if (!out) out = `${paragraph.slice(0, maxChars).replace(/\s+\S*$/, "")}…`;
      break;
    }
    out = out ? `${out}\n\n${paragraph}` : paragraph;
  }
  return out;
}

function numbersOf(text: string): string[] {
  return (text.replace(/(\d),(?=\d{3}\b)/g, "$1").match(/\d+(?:\.\d+)?/g) ?? []).map((n) => String(Number(n)));
}

const ADVICE = /\b(buy|sell|hold|invest in|should (?:you )?(?:buy|sell|invest)|recommend|undervalued|overvalued|good investment|bad investment|price target)\b/i;

/** Keeps only bullets whose every number appears in the source section and that give no advice. */
export function groundedBullets(source: string, bullets: unknown): string[] {
  if (!Array.isArray(bullets)) return [];
  const known = new Set(numbersOf(source));
  const out: string[] = [];
  for (const raw of bullets) {
    if (typeof raw !== "string") continue;
    const bullet = raw.replace(/^[\s•\-*]+/, "").replace(/\s+/g, " ").trim();
    if (bullet.length < 12 || bullet.split(" ").length > 45) continue;
    if (ADVICE.test(bullet)) continue;
    if (!numbersOf(bullet).every((n) => known.has(n))) continue;
    out.push(bullet);
  }
  return out.slice(0, 6);
}

/**
 * Trims a section to what one model request should carry. Risk factors run long, so they keep every short
 * heading-like line (each risk's one-sentence title) plus the opening text; other sections keep their opening.
 */
export function condenseSection(id: SectionId, text: string, maxChars = 24_000): string {
  if (text.length <= maxChars) return text;
  if (id !== "risks") return text.slice(0, maxChars);
  const headings = text.split("\n").map((line) => line.trim()).filter((line) => line.length >= 40 && line.length <= 260 && /[.]$/.test(line));
  let list = "";
  for (const line of headings) {
    if (list.length + line.length > maxChars / 2) break;
    list += `- ${line}\n`;
  }
  return `${list ? `Risk headings:\n${list}\n` : ""}Opening text:\n${text.slice(0, maxChars - list.length - 40)}`;
}
