export type GlossaryEntry = {
  term: string;
  definition: string;
  lessonSlug?: string;
};

export const GLOSSARY: GlossaryEntry[] = [
  { term: "basis points", definition: "One basis point is 0.01 percentage point. 25 basis points is 0.25%.", lessonSlug: "interest-rates" },
  { term: "basis point", definition: "One basis point is 0.01 percentage point.", lessonSlug: "interest-rates" },
  { term: "FOMC", definition: "The Federal Open Market Committee sets the US policy interest rate.", lessonSlug: "interest-rates" },
  { term: "Federal Reserve", definition: "The US central bank. Its rate decisions ripple into loans, savings, and stock prices.", lessonSlug: "interest-rates" },
  { term: "yield", definition: "The income an investor expects from a bond or a dividend, usually as a percent of price.", lessonSlug: "interest-rates" },
  { term: "inflation", definition: "How fast prices of everyday things are rising.", lessonSlug: "inflation" },
  { term: "ETF", definition: "An exchange-traded fund, a basket of investments you can buy like a stock.", lessonSlug: "etfs" },
  { term: "index fund", definition: "A fund that tries to match a market index, such as the S&P 500, instead of picking winners.", lessonSlug: "index-funds" },
  { term: "compound interest", definition: "Earning a return on your contributions and on the returns you already earned.", lessonSlug: "compound-interest" },
  { term: "Roth IRA", definition: "A retirement account you fund with money that has already been taxed. Qualified withdrawals in retirement are tax-free.", lessonSlug: "roth-ira" },
  { term: "diversification", definition: "Spreading money across different investments so one story does not decide everything.", lessonSlug: "diversification" },
  { term: "beta", definition: "How much a stock has tended to move when a factor, often the market, moves.", lessonSlug: "reading-charts" },
  { term: "volatility", definition: "How widely a price swings. Higher volatility means a bumpier ride.", lessonSlug: "reading-charts" },
  { term: "drawdown", definition: "The decline from a high point to a later low, before a new high.", lessonSlug: "reading-charts" },
  { term: "P/E", definition: "Price divided by earnings. A shorthand for how much investors pay for each dollar of profit.", lessonSlug: "reading-charts" },
  { term: "dividend", definition: "Cash a company pays to shareholders, usually from profits.", lessonSlug: "what-is-a-stock" },
  { term: "ex-dividend", definition: "The date when a stock starts trading without the next dividend. Buy before it if you want that payment.", lessonSlug: "what-is-a-stock" },
  { term: "RSI", definition: "Relative Strength Index, a 0–100 gauge of recent up moves versus down moves.", lessonSlug: "reading-charts" },
  { term: "MACD", definition: "A chart tool that compares two moving averages to spot shifts in momentum.", lessonSlug: "reading-charts" },
  { term: "moving average", definition: "The average price over a recent window, used to see the trend under daily noise.", lessonSlug: "reading-charts" },
  { term: "guidance", definition: "What a company says it expects next, often for sales or profit.", lessonSlug: "what-is-a-stock" },
  { term: "margin", definition: "What is left from sales after a set of costs. A thinner margin means less room if costs rise.", lessonSlug: "what-is-a-stock" },
  { term: "earnings", definition: "The profit a company reports for a period.", lessonSlug: "what-is-a-stock" },
  { term: "8-K", definition: "An SEC form companies file when something important happens between quarterly reports.", lessonSlug: "what-is-a-stock" },
];

const SORTED = [...GLOSSARY].sort((a, b) => b.term.length - a.term.length);

export type GlossaryPart =
  | { type: "text"; text: string }
  | { type: "term"; text: string; term: string; definition: string; lessonSlug?: string };

/** First occurrence of each glossary term, longest phrases first. */
export function splitGlossary(text: string, max = 8): GlossaryPart[] {
  const lower = text.toLowerCase();
  const hits: { start: number; end: number; entry: GlossaryEntry }[] = [];
  for (const entry of SORTED) {
    if (hits.length >= max) break;
    const needle = entry.term.toLowerCase();
    const start = lower.indexOf(needle);
    if (start < 0) continue;
    const before = start === 0 ? " " : lower[start - 1];
    const after = lower[start + needle.length] ?? " ";
    if (/[a-z0-9]/i.test(before) || /[a-z0-9]/i.test(after)) continue;
    if (hits.some((hit) => start < hit.end && start + needle.length > hit.start)) continue;
    hits.push({ start, end: start + needle.length, entry });
  }
  hits.sort((a, b) => a.start - b.start);
  const parts: GlossaryPart[] = [];
  let cursor = 0;
  for (const hit of hits) {
    if (hit.start < cursor) continue;
    if (hit.start > cursor) parts.push({ type: "text", text: text.slice(cursor, hit.start) });
    parts.push({
      type: "term",
      text: text.slice(hit.start, hit.end),
      term: hit.entry.term,
      definition: hit.entry.definition,
      lessonSlug: hit.entry.lessonSlug,
    });
    cursor = hit.end;
  }
  if (cursor < text.length) parts.push({ type: "text", text: text.slice(cursor) });
  return parts;
}
