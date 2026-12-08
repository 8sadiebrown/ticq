import type { Observation } from "./macro";

/**
 * The Markets page boards. Everything here has a real source: fund quotes (Finnhub), crypto quotes (Finnhub),
 * and daily series (FRED). Nothing is an index level or a futures price, because there is no free real source
 * for those.
 */
export type FundSpec = { symbol: string; label: string; plain: string };

/** Sector name matches the company catalog's sectors, so a holding can be compared with its sector. */
export const SECTOR_FUNDS: (FundSpec & { sector: string })[] = [
  { symbol: "XLK", sector: "Technology", label: "Tech", plain: "technology stocks" },
  { symbol: "XLC", sector: "Communication Services", label: "Communication", plain: "media, telecom and internet platform stocks" },
  { symbol: "XLF", sector: "Financials", label: "Financials", plain: "banks, insurers and other financial stocks" },
  { symbol: "XLE", sector: "Energy", label: "Energy", plain: "oil, gas and energy stocks" },
  { symbol: "XLI", sector: "Industrials", label: "Industrials", plain: "industrial and transportation stocks" },
  { symbol: "XLY", sector: "Consumer Discretionary", label: "Consumer discretionary", plain: "retail, auto and leisure stocks" },
  { symbol: "XLP", sector: "Consumer Staples", label: "Consumer staples", plain: "food, drink and household goods stocks" },
  { symbol: "XLV", sector: "Health Care", label: "Health care", plain: "health care stocks" },
  { symbol: "XLU", sector: "Utilities", label: "Utilities", plain: "utility stocks" },
  { symbol: "XLRE", sector: "Real Estate", label: "Real estate", plain: "real estate stocks" },
  { symbol: "XLB", sector: "Materials", label: "Materials", plain: "materials and mining stocks" },
];

export const INTERNATIONAL_FUNDS: FundSpec[] = [
  { symbol: "EWJ", label: "Japan", plain: "large Japanese companies" },
  { symbol: "EWU", label: "United Kingdom", plain: "large UK companies" },
  { symbol: "EWG", label: "Germany", plain: "large German companies" },
  { symbol: "VGK", label: "Europe", plain: "large European companies" },
  { symbol: "FXI", label: "China", plain: "large Chinese companies" },
  { symbol: "EWZ", label: "Brazil", plain: "large Brazilian companies" },
  { symbol: "EEM", label: "Emerging markets", plain: "companies in emerging economies" },
];

export const COMMODITY_FUNDS: FundSpec[] = [
  { symbol: "GLD", label: "Gold", plain: "the price of gold" },
  { symbol: "SLV", label: "Silver", plain: "the price of silver" },
  { symbol: "USO", label: "Oil", plain: "the price of U.S. crude oil (through futures)" },
  { symbol: "UNG", label: "Natural gas", plain: "the price of U.S. natural gas (through futures)" },
  { symbol: "UUP", label: "U.S. dollar", plain: "the dollar against a basket of major currencies" },
];

export type CryptoSpec = { symbol: string; label: string; ticker: string };
export const CRYPTO: CryptoSpec[] = [
  { symbol: "BINANCE:BTCUSDT", label: "Bitcoin", ticker: "BTC" },
  { symbol: "BINANCE:ETHUSDT", label: "Ether", ticker: "ETH" },
  { symbol: "BINANCE:SOLUSDT", label: "Solana", ticker: "SOL" },
];

export type FredBoardSpec = { id: string; series: string; group: "fx" | "commodity" | "dollar"; label: string; unit: string; explain: string; decimals: number; prefix?: string; suffix?: string };

export const FRED_BOARD: FredBoardSpec[] = [
  { id: "eur", series: "DEXUSEU", group: "fx", label: "Euro", unit: "dollars per euro", decimals: 4, prefix: "$", explain: "What one euro costs in dollars. Up means the dollar is weaker against the euro." },
  { id: "gbp", series: "DEXUSUK", group: "fx", label: "British pound", unit: "dollars per pound", decimals: 4, prefix: "$", explain: "What one pound costs in dollars." },
  { id: "jpy", series: "DEXJPUS", group: "fx", label: "Japanese yen", unit: "yen per dollar", decimals: 2, prefix: "¥", explain: "How many yen one dollar buys. Up means the dollar is stronger against the yen." },
  { id: "cny", series: "DEXCHUS", group: "fx", label: "Chinese yuan", unit: "yuan per dollar", decimals: 4, prefix: "¥", explain: "How many yuan one dollar buys." },
  { id: "cad", series: "DEXCAUS", group: "fx", label: "Canadian dollar", unit: "Canadian dollars per U.S. dollar", decimals: 4, prefix: "C$", explain: "How many Canadian dollars one U.S. dollar buys." },
  { id: "mxn", series: "DEXMXUS", group: "fx", label: "Mexican peso", unit: "pesos per dollar", decimals: 3, prefix: "Mex$", explain: "How many pesos one dollar buys." },
  { id: "wti", series: "DCOILWTICO", group: "commodity", label: "WTI crude oil", unit: "dollars per barrel", decimals: 2, prefix: "$", explain: "The U.S. benchmark price for a barrel of oil, as reported by the U.S. Energy Information Administration." },
  { id: "brent", series: "DCOILBRENTEU", group: "commodity", label: "Brent crude oil", unit: "dollars per barrel", decimals: 2, prefix: "$", explain: "The international benchmark price for a barrel of oil." },
  { id: "usd", series: "DTWEXBGS", group: "dollar", label: "Broad dollar index", unit: "index, Jan 2006 = 100", decimals: 2, explain: "The dollar against a wide basket of trading partners' currencies, from the Federal Reserve. Higher means a stronger dollar." },
];

export type BoardTile = { id: string; label: string; note: string; price: number | null; changePct: number | null; symbol: string };

export function fundTile(spec: FundSpec, quote: { price: number; prevClose: number } | null | undefined, lead: string): BoardTile {
  return {
    id: spec.symbol,
    symbol: spec.symbol,
    label: spec.label,
    note: `${lead} ${spec.symbol}, a fund that tracks ${spec.plain}`,
    price: quote?.price ?? null,
    changePct: quote ? quote.price / quote.prevClose - 1 : null,
  };
}

export type FredTile = {
  id: string;
  group: FredBoardSpec["group"];
  label: string;
  explain: string;
  unit: string;
  /** "$1.0841" */
  display: string;
  value: number;
  asOf: string;
  changePct: number | null;
};

/** The latest reading and its change from the reading before; null when FRED returned nothing usable. */
export function fredTile(spec: FredBoardSpec, observations: Observation[]): FredTile | null {
  const last = observations.at(-1);
  if (!last) return null;
  const before = observations.at(-2);
  const number = last.value.toLocaleString("en-US", { minimumFractionDigits: spec.decimals, maximumFractionDigits: spec.decimals });
  return {
    id: spec.id,
    group: spec.group,
    label: spec.label,
    explain: spec.explain,
    unit: spec.unit,
    display: `${spec.prefix ?? ""}${number}${spec.suffix ?? ""}`,
    value: last.value,
    asOf: last.date,
    changePct: before && before.value > 0 ? last.value / before.value - 1 : null,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Economic calendar

export type ReleaseSpec = { id: number; key: string; title: string; category: string; importance: "high" | "medium"; why: string };

/** FRED release ids (fred.stlouisfed.org/releases) with a plain-English line for each. */
export const RELEASES: ReleaseSpec[] = [
  { id: 10, key: "cpi", title: "Consumer Price Index (inflation)", category: "Inflation", importance: "high", why: "How much everyday prices rose or fell last month. The Fed watches it closely when deciding on interest rates." },
  { id: 50, key: "jobs", title: "Employment Situation (the jobs report)", category: "Labor", importance: "high", why: "How many jobs the economy added last month and the unemployment rate. A strong or weak report can move rate expectations and stocks." },
  { id: 53, key: "gdp", title: "Gross Domestic Product (GDP)", category: "Growth", importance: "high", why: "The broadest measure of how fast the U.S. economy is growing." },
  { id: 54, key: "pce", title: "Personal Income and Outlays (includes PCE inflation)", category: "Inflation", importance: "high", why: "Income, spending and the PCE price index, the inflation gauge the Fed officially targets." },
  { id: 9, key: "retail", title: "Retail sales", category: "Growth", importance: "medium", why: "How much shoppers spent last month. Consumer spending is about two-thirds of the economy." },
];

/** FOMC meetings, from federalreserve.gov/monetarypolicy/fomccalendars.htm (page last updated Nov 18, 2026). 2027 dates are tentative. */
export const FOMC_MEETINGS: { start: string; end: string }[] = [
  { start: "2026-12-08", end: "2026-12-09" },
  { start: "2027-01-26", end: "2027-01-27" },
  { start: "2027-03-16", end: "2027-03-17" },
  { start: "2027-04-27", end: "2027-04-28" },
  { start: "2027-06-08", end: "2027-06-09" },
  { start: "2027-07-27", end: "2027-07-28" },
  { start: "2027-09-14", end: "2027-09-15" },
  { start: "2027-10-26", end: "2027-10-27" },
  { start: "2027-11-16", end: "2027-11-17" },
];

export const FOMC_SOURCE = "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm";

export type CalendarEvent = { key: string; title: string; category: string; importance: "high" | "medium"; date: string; why: string; source: string; note?: string };

/**
 * Upcoming and just-released events. `releaseDates` maps a release key to its dates from FRED (any order).
 * A release FRED has not scheduled yet is simply absent; nothing is guessed.
 */
export function buildCalendar(releaseDates: Record<string, string[]>, today: string, options: { lookbackDays?: number; horizonDays?: number } = {}): CalendarEvent[] {
  const lookback = options.lookbackDays ?? 7;
  const horizon = options.horizonDays ?? 45;
  const day = (offset: number) => new Date(Date.parse(`${today}T00:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);
  const from = day(-lookback);
  const to = day(horizon);
  const events: CalendarEvent[] = [];
  for (const release of RELEASES) {
    for (const date of releaseDates[release.key] ?? []) {
      if (date < from || date > to) continue;
      events.push({ key: `${release.key}:${date}`, title: release.title, category: release.category, importance: release.importance, date, why: release.why, source: "FRED release calendar" });
    }
  }
  for (const meeting of FOMC_MEETINGS) {
    // The rate decision is announced on the second day.
    if (meeting.end < from || meeting.end > to) continue;
    events.push({
      key: `fomc:${meeting.end}`,
      title: "Fed rate decision (FOMC meeting)",
      category: "Central bank",
      importance: "high",
      date: meeting.end,
      why: `The Federal Reserve's rate-setting committee meets ${meeting.start.slice(5).replace("-", "/")} to ${meeting.end.slice(5).replace("-", "/")} and announces its decision on the second day. It sets the Fed funds rate that loans and savings rates follow.`,
      source: "Federal Reserve",
      note: "Dates are from the Fed's published calendar; later meetings are tentative until confirmed.",
    });
  }
  return events.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}
