import { isGenericLine } from "../copy";
import type { FactorId } from "./impact";
import { money } from "../format";

export type ThemeId =
  | "oil"
  | "rates"
  | "inflation"
  | "jobs"
  | "trade"
  | "china"
  | "consumer"
  | "chips"
  | "housing"
  | "usd"
  | "regulation"
  | "supply"
  | "shipping";

export type ExposureCompany = {
  ticker: string;
  name: string;
  sector?: string;
  industry?: string;
  loadings?: Partial<Record<FactorId, number>>;
};

export type NewsLink = {
  ticker: string;
  kind: "direct" | "indirect";
  direction: "positive" | "negative";
  theme: ThemeId | null;
  strength: number;
  line: string;
  detail: string;
  meansForYou: string;
};

export type Why = {
  line: string;
  detail: string;
  meansForYou: string;
};

const INDIRECT_CAP = 4;
const EXPOSURE_FLOOR = 0.2;

const NON_BUSINESS = /\b(murder|homicide|killed|stabbing|recipe|touchdown|playoff|playoffs|oscar|oscars|grammy|celebrity|box office)\b/i;
const FINANCE_WORD = /\b(stock|stocks|shares|share|market|markets|earnings|revenue|profit|profits|guidance|fed|fomc|powell|rate|rates|inflation|cpi|gdp|pce|oil|opec|crude|brent|wti|yield|yields|bond|bonds|dollar|sec|ipo|merger|dividend|upgrade|downgrade|nasdaq|investor|investors|tariff|tariffs|bank|banks|ceo|quarter|futures|etf|equity|equities|payrolls|jobless|semiconductor|chips)\b/gi;
const STRONG_BUSINESS = /\b(opec|federal reserve|interest rates?|supply cut|rate cut|rate hike|jobless claims|earnings|guidance|wall street|s&p|cpi|fomc)\b/i;

type ThemeRule = {
  id: ThemeId;
  factor: FactorId | null;
  strong: RegExp;
  words: RegExp;
  up: RegExp;
  down: RegExp;
};

const THEMES: ThemeRule[] = [
  { id: "oil", factor: "oil", strong: /\b(opec\+?|brent|wti|crude oil|oil prices?|supply cut|cuts supply|output cut)\b/i, words: /\b(oil|crude|brent|wti|opec|barrel|petroleum)\b/gi, up: /\b(cut|cuts|shortage|jump|surge|higher|rally)\b/i, down: /\b(glut|oversupply|plunge|tumble|lower)\b/i },
  { id: "rates", factor: "rates", strong: /\b(federal reserve|the fed|fomc|powell|interest rates?|rate hike|rate cut|rate cuts)\b/i, words: /\b(fed|fomc|powell|rates|yields|treasury)\b/gi, up: /\b(hike|higher|holds|hold|wait|patient|elevated)\b/i, down: /\b(rate cut|rate cuts|lower rates|easing)\b/i },
  { id: "inflation", factor: "inflation", strong: /\b(cpi|pce|inflation)\b/i, words: /\b(cpi|pce|inflation|prices)\b/gi, up: /\b(hot|high|jump|rise|rises|firm)\b/i, down: /\b(cool|cooler|slow|eases|easing)\b/i },
  { id: "jobs", factor: "market", strong: /\b(jobless claims|nonfarm|payrolls|unemployment rate)\b/i, words: /\b(jobs|jobless|payrolls|unemployment|hiring)\b/gi, up: /\b(low|firm|strong|beat|growth)\b/i, down: /\b(layoffs|rise in claims|weak|miss)\b/i },
  { id: "trade", factor: "trade", strong: /\b(tariffs?|trade war|trade policy)\b/i, words: /\b(tariff|tariffs|trade|duties)\b/gi, up: /\b(new tariff|higher tariff|escalate)\b/i, down: /\b(pause|rollback|ease)\b/i },
  { id: "china", factor: "china", strong: /\b(china|beijing|greater china)\b/i, words: /\b(china|beijing)\b/gi, up: /\b(beat|rebound|growth|strong)\b/i, down: /\b(miss|weak|soft|slump|fall)\b/i },
  { id: "consumer", factor: null, strong: /\b(consumer spending|retail sales|household spending)\b/i, words: /\b(consumer|retail|spending|shoppers)\b/gi, up: /\b(strong|beat|rise|growth)\b/i, down: /\b(miss|weak|slow|slump)\b/i },
  { id: "chips", factor: null, strong: /\b(semiconductors?|advanced packaging|ai chips?|gpu demand)\b/i, words: /\b(chip|chips|semiconductor|gpu|foundry)\b/gi, up: /\b(demand|tight|shortage|boom)\b/i, down: /\b(glut|slowdown|weak)\b/i },
  { id: "housing", factor: null, strong: /\b(housing starts|home sales|mortgage rates|home prices)\b/i, words: /\b(housing|mortgage|homebuilders)\b/gi, up: /\b(rise|jump|strong)\b/i, down: /\b(fall|cool|slow)\b/i },
  { id: "usd", factor: "usd", strong: /\b(the dollar|us dollar|greenback|dollar index)\b/i, words: /\b(dollar|greenback|usd)\b/gi, up: /\b(strengthen|strengthens|surge|higher|gains|rises)\b/i, down: /\b(weaken|weakens|fall|falls|slides)\b/i },
  { id: "regulation", factor: null, strong: /\b(antitrust|regulators|doj suit|sec charges)\b/i, words: /\b(antitrust|regulation|regulator|lawsuit)\b/gi, up: /\b(cleared|dropped|won)\b/i, down: /\b(suit|probe|block|fine)\b/i },
  { id: "supply", factor: null, strong: /\b(supply chain|shipping lanes|port congestion)\b/i, words: /\b(supply chain|bottleneck|backlog)\b/gi, up: /\b(eases|clears|improves)\b/i, down: /\b(tight|delay|snarl|disruption)\b/i },
  { id: "shipping", factor: null, strong: /\b(red sea|shipping disruption|freight rates|storm disruption)\b/i, words: /\b(freight|shipping|hurricane|storm)\b/gi, up: /\b(higher freight|disruption|closed)\b/i, down: /\b(reopen|eases|normal)\b/i },
];

const PRODUCTS: { re: RegExp; ticker: string; label: string }[] = [
  { re: /\biPhone\b/, ticker: "AAPL", label: "the iPhone" },
  { re: /\biPad\b/, ticker: "AAPL", label: "the iPad" },
  { re: /\bMacBook\b/, ticker: "AAPL", label: "the MacBook" },
  { re: /\bApple Watch\b/i, ticker: "AAPL", label: "the Apple Watch" },
];

function count(text: string, re: RegExp): number {
  const flags = re.flags.includes("g") ? re.flags : `${re.flags}g`;
  return [...text.matchAll(new RegExp(re.source, flags))].length;
}

function shortName(name: string): string {
  if (name.startsWith("JPMorgan")) return "JPMorgan";
  if (name.startsWith("Delta")) return "Delta";
  if (name.startsWith("Exxon")) return "Exxon";
  const first = name.split(" ")[0] ?? name;
  return first.length >= 4 ? first : name;
}

function scrubFalseNames(text: string): string {
  return text.replace(/\bapple\s+(pie|cider|sauce|juice|tart|crisp|fritter)\b/gi, " ");
}

export function businessScore(input: { text: string; category?: string; source?: string }): number {
  let score = 0;
  score += Math.min(6, count(input.text, FINANCE_WORD));
  if (STRONG_BUSINESS.test(input.text)) score += 3;
  if (/business|finance|market|economy|earnings|commodit|macro|fx|central/i.test(input.category ?? "")) score += 2;
  if (/crime|sport|entertainment|lifestyle|food/i.test(input.category ?? "")) score -= 4;
  if (/reuters|bloomberg|wsj|wall street journal|financial times|cnbc|barron/i.test(input.source ?? "")) score += 2;
  if (/espn|tmz|variety|eonline/i.test(input.source ?? "")) score -= 3;
  return score;
}

export function isBusinessStory(input: { text: string; category?: string; source?: string }): boolean {
  const score = businessScore(input);
  // A crime or sports headline only counts when its own words are about money, not because of who published it.
  if (NON_BUSINESS.test(input.text) && (score < 4 || count(input.text, FINANCE_WORD) === 0)) return false;
  if (/crime|sport|entertainment/i.test(input.category ?? "") && score < 4) return false;
  return score >= 2;
}

export type ThemeHit = { id: ThemeId; factor: FactorId | null; driverUp: boolean; strength: number };

export function matchThemes(text: string): ThemeHit[] {
  const hits: ThemeHit[] = [];
  for (const theme of THEMES) {
    const strong = theme.strong.test(text);
    const words = count(text, theme.words);
    if (!strong && words < 2) continue;
    let driverUp = true;
    if (theme.id === "rates" && /\b(can wait|not in a hurry|higher for longer|holds rates|rate cuts can wait)\b/i.test(text)) driverUp = true;
    else if (theme.down.test(text) && !theme.up.test(text)) driverUp = false;
    else if (theme.id === "oil" && /\b(cut|cuts)\b/i.test(text)) driverUp = true;
    hits.push({ id: theme.id, factor: theme.factor, driverUp, strength: (strong ? 3 : 0) + words });
  }
  return hits.sort((a, b) => b.strength - a.strength);
}

function stockTone(text: string): "positive" | "negative" {
  const down = count(text, /\b(miss|downgrade|falls?|cuts?|lawsuit|slip|weak|slump|plunge)\b/gi);
  const up = count(text, /\b(beat|raises?|upgrade|surge|record|growth|lifts?)\b/gi);
  return down > up ? "negative" : "positive";
}

function nameNeedles(company: ExposureCompany): string[] {
  const needles = [company.name];
  const first = company.name.split(/\s+/)[0] ?? "";
  if (company.name.includes(" ") && first.length >= 6) needles.push(first);
  return needles;
}

function mentionsCompany(text: string, company: ExposureCompany): "ticker" | "name" | null {
  if (new RegExp(`\\b${company.ticker}\\b`).test(text)) return "ticker";
  for (const needle of nameNeedles(company)) {
    if (new RegExp(`\\b${needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text)) return "name";
  }
  return null;
}

function mechanism(company: ExposureCompany, theme: ThemeId | null, driverUp: boolean, stockUp: boolean): string {
  const who = shortName(company.name);
  if (theme === "oil" && (company.ticker === "DAL" || company.industry === "Airlines" || (company.loadings?.oil ?? 0) < 0)) {
    return driverUp
      ? `Jet fuel is one of ${who}'s biggest costs, so pricier oil can squeeze its profits.`
      : `Jet fuel is one of ${who}'s biggest costs, so cheaper oil can ease that cost.`;
  }
  if (theme === "oil" && (company.ticker === "XOM" || company.ticker === "CVX" || company.sector === "Energy" || (company.loadings?.oil ?? 0) > 0)) {
    return driverUp
      ? `${who} sells oil, so a higher price per barrel can lift its revenue.`
      : `${who} sells oil, so a lower price per barrel can lean against its revenue.`;
  }
  if (theme === "rates" && (company.loadings?.rates ?? 0) > 0) {
    return driverUp
      ? "Banks earn more on loans while rates stay high."
      : "Lower rates can narrow what a bank earns on loans.";
  }
  if (theme === "rates" && (company.loadings?.rates ?? 0) < 0) {
    return driverUp
      ? "Higher rates make future growth worth less today, which often weighs on fast-growing tech stocks."
      : "Lower rates can make future growth worth more today, which often helps fast-growing tech stocks.";
  }
  // When the stock leans the other way from the driver, a "softer demand can help" sentence contradicts itself; say it plainly.
  if (theme === "china") return driverUp === stockUp
    ? `${who} sells into China, so ${driverUp ? "stronger" : "softer"} demand there can ${stockUp ? "help" : "hurt"} its sales.`
    : `${who} sells into China, so this news can ${stockUp ? "help" : "weigh on"} its sales there.`;
  if (theme === "usd") return `A ${driverUp ? "stronger" : "weaker"} dollar can change what ${who}'s overseas sales are worth in dollars.`;
  if (theme === "inflation") return `Inflation can change ${who}'s costs, so a ${driverUp ? "hot" : "cool"} print can ${stockUp ? "help" : "squeeze"} its margin.`;
  if (theme === "chips" || theme === "supply") return `${who} designs or depends on chips, so a ${driverUp ? "tighter" : "easier"} supply can ${stockUp ? "support" : "delay"} its sales.`;
  if (theme === "trade") return `Tariffs can change ${who}'s costs or customers, so this can ${stockUp ? "help" : "hurt"} the business.`;
  if (theme === "jobs" || theme === "consumer") return driverUp === stockUp
    ? `${who} depends on people spending, so a ${driverUp ? "firmer" : "softer"} consumer can ${stockUp ? "help" : "hurt"} sales.`
    : `${who} depends on people spending, so this news can ${stockUp ? "help" : "weigh on"} its sales.`;
  if (theme === "housing") return `Housing and mortgages can reach ${who}, so this can ${stockUp ? "help" : "hurt"} that business.`;
  if (theme === "shipping") return `Shipping disruptions can change ${who}'s costs, so this can ${stockUp ? "help" : "squeeze"} the business.`;
  if (theme === "regulation") return `A regulatory action can change the rules ${who} operates under, which can ${stockUp ? "ease" : "add"} pressure.`;
  if (company.ticker === "AAPL") {
    return stockUp
      ? "Apple makes most of its money from the iPhone and services, so a higher outlook can mean it expects to collect more."
      : "Apple makes most of its money from the iPhone and services, so a weaker outlook can mean that engine is slowing.";
  }
  return stockUp
    ? `${who} makes money from ${(company.industry || company.sector || "its business").toLowerCase()}, so stronger company news can lift what it expects to earn.`
    : `${who} makes money from ${(company.industry || company.sector || "its business").toLowerCase()}, so weaker company news can lean against what it expects to earn.`;
}

type Exposure = { ticker: string; weight: number; sign: number };

function exposures(theme: ThemeHit, companies: ExposureCompany[]): Exposure[] {
  if (theme.factor) {
    const floor = theme.factor === "market" ? 1.2 : EXPOSURE_FLOOR;
    return companies.flatMap((company) => {
      const loading = company.loadings?.[theme.factor as FactorId];
      if (loading === undefined || Math.abs(loading) < floor) return [];
      return [{ ticker: company.ticker, weight: Math.abs(loading), sign: Math.sign(loading) }];
    });
  }
  const pick = (company: ExposureCompany): number | null => {
    if (theme.id === "chips" && /semiconductor|foundry/i.test(company.industry ?? "")) return 0.8;
    if (theme.id === "consumer" && company.sector === "Consumer Discretionary") return 0.45;
    if (theme.id === "housing" && (company.ticker === "JPM" || company.ticker === "CAT")) return company.ticker === "JPM" ? 0.5 : 0.4;
    if (theme.id === "regulation" && /antitrust|tech/i.test(theme.id) && company.sector === "Technology") return 0.5;
    if (theme.id === "supply" && ["TSM", "NVDA", "AAPL"].includes(company.ticker)) return company.ticker === "TSM" ? 0.8 : 0.55;
    if (theme.id === "shipping" && (company.industry === "Airlines" || company.ticker === "XOM")) return company.industry === "Airlines" ? 0.7 : 0.4;
    return null;
  };
  return companies.flatMap((company) => {
    const weight = pick(company);
    if (weight === null) return [];
    const sign = theme.id === "shipping" && company.industry === "Airlines" ? -1 : 1;
    return [{ ticker: company.ticker, weight, sign }];
  });
}

export function linkHeadline(text: string, companies: ExposureCompany[], meta?: { category?: string; source?: string }): NewsLink[] {
  const clean = scrubFalseNames(text);
  if (!isBusinessStory({ text: clean, category: meta?.category, source: meta?.source })) return [];
  const byTicker = new Map(companies.map((company) => [company.ticker, company]));
  const links: NewsLink[] = [];
  const seen = new Set<string>();
  const tone = stockTone(clean);
  for (const product of PRODUCTS) {
    if (!product.re.test(clean) || seen.has(product.ticker)) continue;
    const company = byTicker.get(product.ticker);
    if (!company) continue;
    seen.add(product.ticker);
    const themes = matchThemes(clean);
    const theme = themes[0];
    const driverUp = theme?.driverUp ?? tone === "positive";
    const exposure = theme ? exposures(theme, [company])[0] : undefined;
    const stockUp = exposure ? (exposure.sign > 0 ? driverUp : !driverUp) : tone === "positive";
    links.push(buildLink(company, "direct", theme ?? null, driverUp, stockUp, 5, `${product.label} is ${shortName(company.name)}'s product.`));
  }
  for (const company of companies) {
    if (seen.has(company.ticker)) continue;
    const how = mentionsCompany(clean, company);
    if (!how) continue;
    seen.add(company.ticker);
    const themes = matchThemes(clean);
    const theme = themes.find((hit) => exposures(hit, [company]).length > 0) ?? null;
    const driverUp = theme?.driverUp ?? tone === "positive";
    const exposure = theme ? exposures(theme, [company])[0] : undefined;
    const stockUp = exposure ? (exposure.sign > 0 ? driverUp : !driverUp) : tone === "positive";
    links.push(buildLink(company, "direct", theme, driverUp, stockUp, 4 + (theme?.strength ?? 0), ""));
  }
  const indirect: NewsLink[] = [];
  for (const theme of matchThemes(clean)) {
    for (const exposure of exposures(theme, companies)) {
      if (seen.has(exposure.ticker)) continue;
      const company = byTicker.get(exposure.ticker);
      if (!company) continue;
      const stockUp = exposure.sign > 0 ? theme.driverUp : !theme.driverUp;
      indirect.push(buildLink(company, "indirect", theme, theme.driverUp, stockUp, exposure.weight * theme.strength, ""));
    }
  }
  indirect.sort((a, b) => b.strength - a.strength);
  const kept: NewsLink[] = [];
  const indirectSeen = new Set<string>();
  for (const link of indirect) {
    if (indirectSeen.has(link.ticker)) continue;
    indirectSeen.add(link.ticker);
    kept.push(link);
    if (kept.length >= INDIRECT_CAP) break;
  }
  return [...links, ...kept];
}

function buildLink(
  company: ExposureCompany,
  kind: NewsLink["kind"],
  theme: ThemeHit | null,
  driverUp: boolean,
  stockUp: boolean,
  strength: number,
  detail: string,
): NewsLink {
  const line = mechanism(company, theme?.id ?? null, driverUp, stockUp);
  return {
    ticker: company.ticker,
    kind,
    direction: stockUp ? "positive" : "negative",
    theme: theme?.id ?? null,
    strength,
    line,
    // Detail only carries what the line does not already say.
    detail: detail && detail.trim() !== line.trim() ? detail.trim() : "",
    meansForYou: "",
  };
}

export function linksForStory(
  story: { headline: string; takeaway?: string; detail?: string; direct?: { ticker: string; returnShock: number; note: string }[] },
  companies: ExposureCompany[],
): NewsLink[] {
  const text = [story.headline, story.takeaway, story.detail].filter(Boolean).join(". ");
  const links = linkHeadline(text, companies);
  const byTicker = new Map(companies.map((company) => [company.ticker, company]));
  for (const named of story.direct ?? []) {
    const company = byTicker.get(named.ticker);
    const existing = links.find((link) => link.ticker === named.ticker);
    if (existing) {
      existing.kind = "direct";
      if (!existing.theme && company) {
        const stockUp = named.returnShock >= 0;
        existing.direction = stockUp ? "positive" : "negative";
        const noted = named.note && !/named in the story|effect can land/i.test(named.note) ? named.note.replace(/\.$/, "") + "." : null;
        existing.line = noted ?? mechanism(company, null, stockUp, stockUp);
      }
      continue;
    }
    if (!company) continue;
    const theme = matchThemes(scrubFalseNames(text))[0] ?? null;
    const driverUp = theme?.driverUp ?? named.returnShock >= 0;
    const exposure = theme ? exposures(theme, [company])[0] : undefined;
    const stockUp = exposure ? (exposure.sign > 0 ? driverUp : !driverUp) : named.returnShock >= 0;
    links.unshift(buildLink(company, "direct", theme, driverUp, stockUp, 4, named.note));
  }
  const indirect = links.filter((link) => link.kind === "indirect").slice(0, INDIRECT_CAP);
  return [...links.filter((link) => link.kind === "direct"), ...indirect];
}

const NO_DRIVER = "No clear driver found today.";

function displayedDollars(value: number): number {
  return Math.round(value);
}

function signedDollars(value: number): string {
  const rounded = displayedDollars(value);
  if (rounded > 0) return `+${money(rounded, 0)}`;
  return money(rounded, 0);
}

function storyPhrase(theme: ThemeId | null, headline: string): string {
  if (theme === "oil" && /cut/i.test(headline)) return "oil cut";
  if (theme === "oil") return "oil story";
  if (theme === "rates") return "Fed story";
  if (theme === "inflation") return "inflation story";
  if (theme === "jobs") return "jobs story";
  if (theme === "chips" || theme === "supply") return "chip story";
  if (theme === "china") return "China story";
  if (theme === "usd") return "dollar story";
  const clip = headline.length > 52 ? `${headline.slice(0, 49)}…` : headline;
  return `“${clip}”`;
}

function contradicts(direction: "positive" | "negative", changePct: number, day?: number): boolean {
  const actual = day !== undefined ? day : changePct;
  const tiny = day !== undefined ? Math.abs(actual) < 0.5 : Math.abs(changePct) < 0.002;
  if (tiny) return false;
  return (direction === "positive") !== actual > 0;
}

export function explainTickerMove(input: {
  ticker: string;
  name: string;
  changePct: number;
  day?: number;
  stories: { headline: string; takeaway?: string; detail?: string; direct?: { ticker: string; returnShock: number; note: string }[] }[];
  companies: ExposureCompany[];
  sectorName?: string;
  sectorChange?: number;
  marketChange?: number;
  earningsSoon?: boolean;
}): Why {
  let best: NewsLink | null = null;
  for (const story of input.stories) {
    const link = linksForStory(story, input.companies).find((item) => item.ticker === input.ticker);
    // "X makes money from Y" explains nothing about today, so it never wins over the sector or market fallback.
    if (link && !isGenericLine(link.line) && (!best || link.strength > best.strength)) best = link;
  }
  if (best) {
    const opposite = contradicts(best.direction, input.changePct, input.day);
    const oppositeLine = opposite ? " But it moved opposite to what the story suggests." : "";
    return {
      line: `${best.line}${oppositeLine}`,
      detail: best.detail,
      meansForYou: "",
    };
  }
  if (input.sectorChange !== undefined && Math.abs(input.sectorChange) >= 0.008 && input.sectorName) {
    const up = input.sectorChange >= 0;
    return {
      line: `The ${input.sectorName} group is ${up ? "up" : "down"} today, so ${shortName(input.name)} can lean with that group.`,
      detail: `No single story names ${input.name}. The sector move is ${(input.sectorChange * 100).toFixed(1)}%.`,
      meansForYou: "",
    };
  }
  if (input.marketChange !== undefined && Math.abs(input.marketChange) >= 0.004 && Math.sign(input.marketChange) === Math.sign(input.changePct || input.marketChange)) {
    return {
      line: "The broad market is moving the same way, so this can be a market-wide day rather than a company story.",
      detail: `The index move is ${(input.marketChange * 100).toFixed(1)}%.`,
      meansForYou: "",
    };
  }
  if (input.earningsSoon) {
    return {
      line: "Earnings are close, so the shares can move on the upcoming report as much as on today's headlines.",
      detail: "",
      meansForYou: "",
    };
  }
  return {
    line: NO_DRIVER,
    detail: "",
    meansForYou: "",
  };
}

function roleLabel(company: ExposureCompany | undefined, link: NewsLink): string {
  if (company?.industry === "Airlines") return "airlines";
  if (/bank/i.test(company?.industry ?? "") || company?.ticker === "JPM") return "banks";
  if (link.theme === "oil" && ((company?.loadings?.oil ?? 0) > 0 || company?.sector === "Energy")) return "energy";
  if (link.theme === "rates" && (company?.loadings?.rates ?? 0) < 0) return "growth tech";
  if (link.theme === "chips" || link.theme === "supply") return "chip names";
  if (company?.sector) return company.sector.toLowerCase();
  return link.ticker.toLowerCase();
}

export function attributeDay(
  holdings: { ticker: string; name: string; day: number }[],
  stories: { headline: string; takeaway?: string; detail?: string; direct?: { ticker: string; returnShock: number; note: string }[] }[],
  companies: ExposureCompany[],
): Why & { parts: { label: string; dollar: number; line: string }[] } {
  const byTicker = new Map(companies.map((company) => [company.ticker, company]));
  const buckets = new Map<string, { label: string; dollar: number; lean: "positive" | "negative" | null; phrase: string; line: string }>();
  for (const holding of holdings) {
    let best: NewsLink | null = null;
    let headline = "";
    for (const story of stories) {
      const link = linksForStory(story, companies).find((item) => item.ticker === holding.ticker);
      if (link && (!best || link.strength > best.strength)) {
        best = link;
        headline = story.headline;
      }
    }
    const company = byTicker.get(holding.ticker);
    const label = best ? roleLabel(company, best) : "other names";
    const phrase = best ? storyPhrase(best.theme, headline) : "";
    const key = best ? `${label}|${best.theme}|${best.direction}` : "other";
    const current = buckets.get(key) ?? { label, dollar: 0, lean: best?.direction ?? null, phrase, line: best?.line ?? "No clear driver found today." };
    current.dollar += displayedDollars(holding.day);
    buckets.set(key, current);
  }
  const parts = [...buckets.values()]
    .map((row) => {
      const against = row.lean !== null && row.dollar !== 0 && (row.lean === "positive") !== row.dollar > 0;
      const note = !row.phrase ? "" : against ? ` despite the ${row.phrase.replace(" story", "")}` : ` on the ${row.phrase}`;
      return { label: row.label, dollar: row.dollar, line: `${row.line}${against ? " Moved opposite to what the story suggests." : ""}`, note };
    })
    .sort((a, b) => Math.abs(b.dollar) - Math.abs(a.dollar));
  const total = holdings.reduce((sum, holding) => sum + displayedDollars(holding.day), 0);
  const line = parts.length
    ? `${signedDollars(total)} today: ${parts.map((part) => `${part.label} ${signedDollars(part.dollar)}${part.note}`).join(", ")}.`
    : "No holdings to attribute today.";
  return {
    line,
    detail: parts.map((part) => `${part.label} ${signedDollars(part.dollar)}. ${part.line}`).join(" "),
    meansForYou: "The pieces add up to today's total. A group that moved despite the story has another driver in the mix. This is not a verdict on the portfolio.",
    parts: parts.map(({ label, dollar, line: partLine }) => ({ label, dollar, line: partLine })),
  };
}

export function explainAlert(title: string, body: string, ticker: string | null): Why {
  const text = `${title} ${body}`;
  const who = ticker ?? "a name you follow";
  if (/filing|8-k|10-q|form 4/i.test(text)) {
    return {
      line: `This fired because a new filing showed up for ${who}.`,
      detail: body,
      meansForYou: "A filing can add facts before the next earnings report. Reading it is the point. It is not a recommendation to trade.",
    };
  }
  if (/earnings|reports on/i.test(text)) {
    return {
      line: `This fired because an earnings date or result is in view for ${who}.`,
      detail: body,
      meansForYou: "Earnings can make a stock jumpier. The alert means the calendar or the report changed, not that you should buy or sell.",
    };
  }
  if (/\b(oil|opec|crude)\b/i.test(text)) {
    return {
      line: `This fired because an oil story can reach ${who}.`,
      detail: body,
      meansForYou: "Fuel costs and the price of the barrel often move airlines and producers in opposite directions. The alert is a reason to look, not a trade.",
    };
  }
  if (/\b(fed|rates|fomc)\b/i.test(text)) {
    return {
      line: `This fired because a rates story can reach ${who}.`,
      detail: body,
      meansForYou: "Rate news often matters for banks and for growth stocks, in different directions. It can be a backdrop, not a command.",
    };
  }
  return {
    line: `This fired because a rule matched ${who}.`,
    detail: body || title,
    meansForYou: "An alert is a nudge to read. It is not an instruction to buy or sell.",
  };
}

export function explainMetric(metric: "pe" | "dividend" | "beta" | "earnings" | "sample" | "live" | "unannounced"): Why {
  const copy: Record<typeof metric, Why> = {
    pe: {
      line: "P/E is the price divided by profit, so a higher number can mean investors are paying more for each dollar of earnings.",
      detail: "It is a shorthand, not a verdict. A fast-growing company often has a higher P/E than a mature one.",
      meansForYou: "Use it to compare similar companies. It is not a signal to buy or sell.",
    },
    dividend: {
      line: "Dividend yield is the cash payout divided by the price. It can change if the price or the payment changes.",
      detail: "A yield is not a promised return. The company can raise, cut, or skip a payment.",
      meansForYou: "It tells you how much cash the shares have been paying relative to the price today.",
    },
    beta: {
      line: "Beta is how much this stock has tended to move with a factor. A higher beta can mean a bumpier ride.",
      detail: "Ticq estimates beta from sample return history when a live factor history is not available.",
      meansForYou: "It describes the past relationship. It does not predict tomorrow.",
    },
    earnings: {
      line: "The earnings date is when the company is due to report. The shares can move more around that day.",
      detail: "Dates slip. A date on the calendar is a plan, not a result.",
      meansForYou: "Knowing the date helps you expect a jumpy day. It does not say whether the report will please investors.",
    },
    sample: {
      line: "Sample means this figure is an illustration, not a live market print.",
      detail: "Sample calendars, fundamentals, and risk history stay in place when a free data plan does not include them.",
      meansForYou: "Treat the shape as a lesson. Do not treat the level as today's price.",
    },
    live: {
      line: "Live means this figure came from the market feed. It can change, and it is not a target.",
      detail: "Quotes are cached for a short time so the free data plan is not exhausted.",
      meansForYou: "A live price is a fact about the last print we received. It is not a forecast.",
    },
    unannounced: {
      line: "No date announced means the feed had no report in the window. That is not a forecast.",
      detail: "The company may still have a date that the free calendar does not list.",
      meansForYou: "Absence from the feed is not news that the company will not report.",
    },
  };
  return copy[metric];
}

export function explainMarketMove(group: string, name: string, changePct: number): Why {
  const way = changePct >= 0 ? "up" : "down";
  if (group === "Commodities" && /oil|crude|brent|wti/i.test(name)) {
    return {
      line: changePct >= 0
        ? "Energy producers often lean up when oil rises, and airlines can lean down because fuel is a cost."
        : "Cheaper oil can help airlines on fuel costs, and it can lean against producers.",
      detail: `${name} is ${way} ${(Math.abs(changePct) * 100).toFixed(1)}% in this sample snapshot.`,
      meansForYou: "If you hold an airline or an oil producer, this is often the theme that connects them.",
    };
  }
  if (group === "Yields" || /yield|10y|treasury/i.test(name)) {
    return {
      line: "Yields often matter for banks, which can earn more when rates are high, and for growth stocks, which can lean the other way.",
      detail: `${name} is ${way}.`,
      meansForYou: "A yield move is a rates story. It can reach more than one kind of stock.",
    };
  }
  if (group === "FX" || /dollar|dxy/i.test(name)) {
    return {
      line: "A stronger dollar can shrink overseas profits once they are counted in dollars, and a weaker dollar can do the reverse.",
      detail: `${name} is ${way}.`,
      meansForYou: "Global brands you hold can care about this even when the headline is not about them.",
    };
  }
  if (group === "Indexes") {
    return {
      line: "A broad index often moves funds and the stocks inside it together.",
      detail: `${name} is ${way} ${(Math.abs(changePct) * 100).toFixed(1)}%.`,
      meansForYou: "If your stocks rhyme with the index today, the cause can be the market, not a company story.",
    };
  }
  if (group === "Crypto") {
    return {
      line: "Crypto often trades on its own mood. It can rhyme with speculative stocks, and it often does not.",
      detail: `${name} is ${way}.`,
      meansForYou: "Do not assume a bitcoin move explains a stock you hold.",
    };
  }
  return {
    line: "This quote is market backdrop. It can matter when a stock you hold is tied to the same theme.",
    detail: `${name} is ${way}.`,
    meansForYou: "Use it as context. It is not a reason by itself to trade.",
  };
}

export function explainCalendarItem(title: string, category: string): Why {
  const text = `${title} ${category}`;
  const theme = matchThemes(text)[0];
  if (theme?.id === "inflation") {
    return {
      line: "Inflation prints often move interest rates, so banks and growth stocks can care, in different directions.",
      detail: title,
      meansForYou: "A hot print can keep rates higher. A cool print can reopen talk of cuts. Neither one is a trading instruction.",
    };
  }
  if (theme?.id === "jobs") {
    return {
      line: "A firm job market can keep the Fed from cutting, which often matters for banks and for anyone with a loan.",
      detail: title,
      meansForYou: "Jobs data is about paychecks and about interest rates. It can support spending and also delay cheaper borrowing.",
    };
  }
  if (theme?.id === "rates") {
    return {
      line: "A central-bank event often moves yields, banks, and the discount rate investors use for growth stocks.",
      detail: title,
      meansForYou: "You can feel it in savings and in loans. Stocks can lean with it, and they can ignore it.",
    };
  }
  return {
    line: `${category || "This"} news often matters for companies whose costs or customers move with it.`,
    detail: title,
    meansForYou: "Read who is exposed before assuming your whole portfolio cares.",
  };
}

/** One cause-and-effect sentence per theme, used when a live headline arrives without its own summary. */
const THEME_EXPLAINER: Record<ThemeId, string> = {
  oil: "Oil feeds into fuel costs, so moves here tend to squeeze or help airlines and push energy producers the other way.",
  rates: "Interest-rate news changes borrowing costs, which usually matters most for banks and fast-growing tech.",
  inflation: "Inflation data shapes the Fed's next rate move, and that ripples through most stocks.",
  jobs: "Jobs data shows how much room people have to spend, and it guides the Fed on rates.",
  trade: "Tariff and trade news changes costs for companies that import parts or sell abroad.",
  china: "China is a big market for many US brands, so demand there can show up in their sales.",
  consumer: "Consumer spending drives sales for retailers, restaurants and big brands.",
  chips: "Chip supply sets how fast phones, PCs and AI servers can ship.",
  housing: "Housing and mortgage news reaches banks, builders and home-related retailers.",
  usd: "A stronger dollar shrinks what US companies earn abroad once it is counted in dollars; a weaker one does the reverse.",
  regulation: "A regulatory move can change the rules a company operates under, and with them its costs or growth.",
  supply: "Supply-chain strain can delay products and raise costs for companies that depend on those parts.",
  shipping: "Shipping disruptions raise costs and slow deliveries for companies that move goods by sea.",
};

/**
 * Ticq's own one-line explanation for a headline that has no summary: the specific company link when the
 * story names one, otherwise the theme's cause and effect, otherwise nothing (the headline stands alone).
 */
export function storyExplainer(text: string, links: NewsLink[], meta?: { category?: string; source?: string }): string {
  // A company link counts only when it has a real mechanism (a theme); "X makes money from Y" is filler.
  const direct = links.find((link) => link.kind === "direct" && link.theme);
  if (direct?.line) return direct.line;
  const theme = isBusinessStory({ text, category: meta?.category, source: meta?.source }) ? matchThemes(scrubFalseNames(text))[0] : undefined;
  return theme ? THEME_EXPLAINER[theme.id] : "";
}
