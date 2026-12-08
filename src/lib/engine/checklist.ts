import { formatChange, formatValue, type Financials, type MetricId, type MetricRow } from "./sec";

export type ChecklistItem = {
  id: string;
  question: string;
  /** This company's actual figure, in plain words; null when the data isn't there. */
  finding: string | null;
  why: string;
};

function rowOf(fin: Financials | null, id: MetricId): MetricRow | undefined {
  return fin?.rows.find((row) => row.id === id);
}

/** The latest value with a reading, its period label, and the earliest one in the window. */
function span(fin: Financials, row: MetricRow): { last: number; lastLabel: string; first: number; firstLabel: string; lastIndex: number } | null {
  const points = row.annual.map((value, index) => ({ value, index })).filter((point) => point.value !== null) as { value: number; index: number }[];
  if (!points.length) return null;
  const last = points[points.length - 1];
  const first = points[0];
  return { last: last.value, lastLabel: fin.annual[last.index].label, first: first.value, firstLabel: fin.annual[first.index].label, lastIndex: last.index };
}

export function buildChecklist(input: {
  fin: Financials | null;
  pe: number | null;
  risks: string[];
  news: { headline: string }[];
  riskLink?: string | null;
}): ChecklistItem[] {
  const { fin } = input;
  const items: ChecklistItem[] = [];

  const revenue = rowOf(fin, "revenue");
  const revSpan = fin && revenue ? span(fin, revenue) : null;
  items.push({
    id: "growth",
    question: "Is revenue growing?",
    finding: revSpan && revenue
      ? `Revenue was ${formatValue(revSpan.last, "usd")} in ${revSpan.lastLabel}${revenue.annualYoy[revSpan.lastIndex] !== null ? `, ${formatChange(revenue.annualYoy[revSpan.lastIndex], "usd")} from the year before` : ""}.${revSpan.firstLabel !== revSpan.lastLabel ? ` In ${revSpan.firstLabel} it was ${formatValue(revSpan.first, "usd")}.` : ""}`
      : null,
    why: "Growing sales give a business room to invest and absorb bad years. Shrinking sales are worth understanding before anything else.",
  });

  const income = rowOf(fin, "netIncome");
  const incSpan = fin && income ? span(fin, income) : null;
  const profitableYears = income ? income.annual.filter((value) => value !== null && value > 0).length : 0;
  const reportedYears = income ? income.annual.filter((value) => value !== null).length : 0;
  items.push({
    id: "profit",
    question: "Is it profitable?",
    finding: incSpan
      ? `Net income was ${formatValue(incSpan.last, "usd")} in ${incSpan.lastLabel} (${incSpan.last >= 0 ? "a profit" : "a loss"}). Profitable in ${profitableYears} of the last ${reportedYears} reported years.`
      : null,
    why: "Steady profits mean the business pays for itself. A young company can lose money on purpose while it grows, which carries more uncertainty.",
  });

  const opMargin = rowOf(fin, "operatingMargin");
  const marginSpan = fin && opMargin ? span(fin, opMargin) : null;
  items.push({
    id: "margins",
    question: "Which way are margins going?",
    finding: marginSpan
      ? `Operating margin was ${formatValue(marginSpan.last, "pct")} in ${marginSpan.lastLabel}${marginSpan.firstLabel !== marginSpan.lastLabel ? `, versus ${formatValue(marginSpan.first, "pct")} in ${marginSpan.firstLabel}` : ""}.`
      : null,
    why: "A rising margin can mean pricing power or better efficiency. A falling one can mean higher costs or more competition.",
  });

  const cash = rowOf(fin, "cash");
  const debt = rowOf(fin, "debt");
  const cashSpan = fin && cash ? span(fin, cash) : null;
  const debtSpan = fin && debt ? span(fin, debt) : null;
  items.push({
    id: "debt",
    question: "How does debt compare with cash?",
    finding: cashSpan || debtSpan
      ? `${debtSpan ? `Debt was ${formatValue(debtSpan.last, "usd")} at the end of ${debtSpan.lastLabel}` : `No debt figure appears in the filings for ${fin?.annual.at(-1)?.label ?? "the latest year"}`}${cashSpan ? `; cash was ${formatValue(cashSpan.last, "usd")} at the end of ${cashSpan.lastLabel}` : ""}.${debtSpan && cashSpan && cashSpan.last > 0 ? (debtSpan.last > cashSpan.last ? ` Debt is about ${(debtSpan.last / cashSpan.last).toFixed(1)} times cash.` : " Cash covers the debt.") : ""}`
      : null,
    why: "Debt isn't bad by itself, but heavy debt leaves less room in a downturn, especially when interest rates are high.",
  });

  const ocf = rowOf(fin, "operatingCashFlow");
  const ocfSpan = fin && ocf ? span(fin, ocf) : null;
  items.push({
    id: "cashflow",
    question: "Do profits turn into cash?",
    finding: ocfSpan && incSpan && incSpan.lastLabel === ocfSpan.lastLabel
      ? `Operating cash flow was ${formatValue(ocfSpan.last, "usd")} against net income of ${formatValue(incSpan.last, "usd")} in ${ocfSpan.lastLabel}.${incSpan.last > 0 ? ` That's ${(ocfSpan.last / incSpan.last).toFixed(1)} times earnings.` : ""}`
      : ocfSpan ? `Operating cash flow was ${formatValue(ocfSpan.last, "usd")} in ${ocfSpan.lastLabel}.` : null,
    why: "Cash flow close to or above earnings is a sign the profits are real. Earnings that keep running ahead of cash are worth a closer look.",
  });

  const shares = rowOf(fin, "dilutedShares");
  const shareSpan = fin && shares ? span(fin, shares) : null;
  items.push({
    id: "dilution",
    question: "Is the share count rising (dilution)?",
    finding: shareSpan && shareSpan.firstLabel !== shareSpan.lastLabel
      ? `The diluted share count went from ${formatValue(shareSpan.first, "shares")} in ${shareSpan.firstLabel} to ${formatValue(shareSpan.last, "shares")} in ${shareSpan.lastLabel} (${formatChange(shareSpan.last / shareSpan.first - 1, "shares")}).`
      : null,
    why: "When a company issues new shares, each existing share owns a smaller slice. A falling count usually means it is buying shares back.",
  });

  items.push({
    id: "risks",
    question: "What are the top risks the company names?",
    finding: input.risks.length ? input.risks.slice(0, 3).join(" ") : null,
    why: "Every annual report lists what could hurt the business. It is worth reading the risks the company itself calls out.",
  });

  items.push({
    id: "valuation",
    question: "What are you paying for each dollar of profit?",
    finding: input.pe !== null && input.pe > 0
      ? `The P/E ratio is ${input.pe.toFixed(1)}: the share price is about ${input.pe.toFixed(0)} times the last year's earnings per share.`
      : "No P/E ratio is available, which can happen when a company isn't profitable.",
    why: "A high P/E means investors expect a lot of growth; a low one can mean low expectations or real problems. It is most useful next to similar companies and the company's own history.",
  });

  items.push({
    id: "news",
    question: "What has happened recently?",
    finding: input.news.length ? `${input.news.length} news ${input.news.length === 1 ? "story" : "stories"} in the last 30 days. Latest: “${input.news[0].headline}”.` : "No company news in the last 30 days.",
    why: "Earnings dates, product launches, lawsuits, deals and leadership changes can all move a stock. News explains what happened, not what happens next.",
  });

  return items;
}
