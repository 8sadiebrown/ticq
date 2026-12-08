import { describe, expect, it } from "vitest";
import { buildFinancials, excerpt, extractSections, filingUrls, formatChange, formatValue, formExplainer, groundedBullets, htmlToText, padCik, parseSubmissions, parseTickerMap, searchCompanies, secTicker } from "./sec";

const fact = (start: string | undefined, end: string, val: number, form = "10-K", filed = "2026-11-01", fp = "FY") => ({ start, end, val, accn: "x", form, filed, fp });

describe("ticker map and search", () => {
  const entries = parseTickerMap({
    0: { cik_str: 320193, ticker: "AAPL", title: "Apple Inc." },
    1: { cik_str: 1018724, ticker: "AMZN", title: "AMAZON COM INC" },
    2: { cik_str: 1067983, ticker: "BRK-B", title: "BERKSHIRE HATHAWAY INC" },
    3: { cik_str: 1067983, ticker: "BRK-A", title: "BERKSHIRE HATHAWAY INC" },
    4: { cik_str: 999, ticker: "APLE", title: "Apple Hospitality REIT, Inc." },
    5: { bad: true },
  });
  it("parses and pads", () => {
    expect(entries).toHaveLength(5);
    expect(padCik(320193)).toBe("0000320193");
    expect(secTicker("brk.b")).toBe("BRK-B");
  });
  it("ranks an exact ticker first, then names, one row per company", () => {
    expect(searchCompanies(entries, "aapl")[0].ticker).toBe("AAPL");
    expect(searchCompanies(entries, "apple").map((e) => e.ticker)).toEqual(["AAPL", "APLE"]);
    expect(searchCompanies(entries, "amazon")[0].ticker).toBe("AMZN");
    expect(searchCompanies(entries, "BRK.B")[0].ticker).toBe("BRK-B");
    expect(searchCompanies(entries, "berkshire")).toHaveLength(1);
    expect(searchCompanies(entries, "")).toEqual([]);
  });
});

describe("submissions", () => {
  const parsed = parseSubmissions({
    cik: "0000320193",
    name: "Apple Inc.",
    tickers: ["AAPL"],
    sicDescription: "Electronic Computers",
    filings: {
      recent: {
        accessionNumber: ["0000320193-26-000100", "0001140361-26-000001", "0000320193-26-000090", "0000320193-26-000080"],
        form: ["10-K", "4", "8-K", "DEF 14A"],
        filingDate: ["2026-10-31", "2026-10-30", "2026-10-30", "2026-01-10"],
        reportDate: ["2026-09-26", "", "2026-10-30", ""],
        primaryDocument: ["aapl-20260926.htm", "x.xml", "a8k.htm", "proxy.htm"],
        primaryDocDescription: ["10-K", "", "8-K", ""],
        items: ["", "", "2.02,9.01", ""],
      },
    },
  });
  it("keeps the main forms with SEC links", () => {
    expect(parsed?.filings.map((f) => f.form)).toEqual(["10-K", "8-K", "DEF 14A"]);
    expect(parsed?.filings[0].url).toBe("https://www.sec.gov/Archives/edgar/data/320193/000032019326000100/aapl-20260926.htm");
    expect(filingUrls(320193, "0000320193-26-000100", "").url).toContain("-index.htm");
    expect(formExplainer("8-K", parsed?.filings[1].items)).toContain("quarterly results");
    expect(formExplainer("DEF 14A")).toContain("vote");
    expect(parseSubmissions(null)).toBeNull();
  });
});

describe("company facts", () => {
  const facts = {
    entityName: "Example Co",
    facts: {
      dei: { EntityCommonStockSharesOutstanding: { units: { shares: [fact(undefined, "2026-10-15", 1000, "10-K", "2026-11-01")] } } },
      "us-gaap": {
        // Older years use "SalesRevenueNet", newer ones the ASC 606 tag.
        SalesRevenueNet: { units: { USD: [fact("2022-01-01", "2022-12-31", 80, "10-K", "2023-02-01")] } },
        RevenueFromContractWithCustomerExcludingAssessedTax: {
          units: {
            USD: [
              fact("2023-01-01", "2023-12-31", 100, "10-K", "2024-02-01"),
              fact("2024-01-01", "2024-12-31", 110, "10-K", "2025-02-01"),
              fact("2025-01-01", "2025-12-31", 121, "10-K", "2026-02-01"),
              fact("2024-07-01", "2024-09-30", 28, "10-Q", "2024-11-01", "Q3"),
              fact("2025-01-01", "2025-09-30", 90, "10-Q", "2025-11-01", "Q3"),
              fact("2025-07-01", "2025-09-30", 31, "10-Q", "2025-11-01", "Q3"),
              fact("2024-10-01", "2024-12-31", 30, "10-Q", "2025-02-01", "Q4"),
            ],
          },
        },
        NetIncomeLoss: { units: { USD: [fact("2024-01-01", "2024-12-31", 10), fact("2025-01-01", "2025-12-31", 12, "10-K", "2026-02-01"), fact("2025-01-01", "2025-12-31", 13, "10-K/A", "2026-06-01")] } },
        GrossProfit: { units: { USD: [fact("2024-01-01", "2024-12-31", 44), fact("2025-01-01", "2025-12-31", 50)] } },
        NetCashProvidedByUsedInOperatingActivities: { units: { USD: [fact("2025-01-01", "2025-12-31", 20)] } },
        PaymentsToAcquirePropertyPlantAndEquipment: { units: { USD: [fact("2025-01-01", "2025-12-31", 5)] } },
        CashAndCashEquivalentsAtCarryingValue: { units: { USD: [fact(undefined, "2025-12-31", 40), fact(undefined, "2024-12-31", 30)] } },
        LongTermDebtNoncurrent: { units: { USD: [fact(undefined, "2025-12-31", 60)] } },
        LongTermDebtCurrent: { units: { USD: [fact(undefined, "2025-12-31", 5)] } },
        CommercialPaper: { units: { USD: [fact(undefined, "2025-12-31", 2)] } },
        EarningsPerShareDiluted: { units: { "USD/shares": [fact("2025-01-01", "2025-12-31", 1.2), fact("2024-01-01", "2024-12-31", 1.0)] } },
      },
    },
  };
  const fin = buildFinancials(facts)!;
  const get = (id: string) => fin.rows.find((r) => r.id === id)!;
  it("merges revenue tags across years and computes YoY", () => {
    expect(fin.annual.map((p) => p.label)).toEqual(["FY2022", "FY2023", "FY2024", "FY2025"]);
    expect(get("revenue").annual).toEqual([80, 100, 110, 121]);
    expect(get("revenue").annualYoy[3]).toBeCloseTo(0.1);
    expect(get("revenue").tags).toEqual(expect.arrayContaining(["SalesRevenueNet", "RevenueFromContractWithCustomerExcludingAssessedTax"]));
  });
  it("uses the latest filing for a restated year", () => {
    expect(get("netIncome").annual[3]).toBe(13);
  });
  it("derives the fourth quarter from the annual figure minus nine months", () => {
    const ends = fin.quarterly.map((p) => p.end);
    expect(ends).toContain("2025-12-31");
    const index = ends.indexOf("2025-12-31");
    expect(get("revenue").quarterly[index]).toBe(31);
    expect(get("revenue").quarterlyYoy[index]).toBeCloseTo(31 / 30 - 1);
  });
  it("works out free cash flow, margins, debt and shares", () => {
    expect(get("freeCashFlow").annual[3]).toBe(15);
    expect(get("grossMargin").annual[3]).toBeCloseTo((50 / 121) * 100);
    expect(get("grossMargin").annualYoy[3]).toBeCloseTo((50 / 121) * 100 - 40);
    expect(get("debt").annual[3]).toBe(67);
    expect(get("cash").annual[3]).toBe(40);
    expect(get("eps").annualYoy[3]).toBeCloseTo(0.2);
    expect(fin.sharesOutstanding).toEqual({ value: 1000, asOf: "2026-10-15" });
    expect(fin.rows.every((r) => r.explain && r.lookFor)).toBe(true);
  });
  it("returns null without US GAAP facts", () => {
    expect(buildFinancials({ facts: {} })).toBeNull();
  });
  it("formats values", () => {
    expect(formatValue(391_035_000_000, "usd")).toBe("$391B");
    expect(formatValue(-1_250_000, "usd")).toBe("-$1.3M");
    expect(formatValue(6.08, "eps")).toBe("$6.08");
    expect(formatValue(45.23, "pct")).toBe("45.2%");
    expect(formatValue(null, "usd")).toBe("—");
    expect(formatChange(0.1, "usd")).toBe("+10.0%");
    expect(formatChange(-1.25, "pct")).toBe("-1.3 pts");
  });
});

describe("filing sections", () => {
  const filler = (word: string) => `${word} sells devices and services around the world, and its results depend on demand in every region it serves. `.repeat(8);
  const html = `<html><head><style>.x{}</style></head><body><ix:header><div>hidden 999</div></ix:header>
    <table><tr><td>Item 1.</td><td>Business</td><td>1</td></tr><tr><td>Item 1A.</td><td>Risk Factors</td><td>5</td></tr></table>
    <div>Item 1.&#160;&#160;&#160;&#160;Business</div><p>${filler("The Company")}</p>
    <div>Item 1A. Risk Factors</div><p>${filler("Risk: the Company")} Net sales fell 3% in 2025.</p>
    <div>Item 1B. Unresolved Staff Comments</div><p>None.</p>
    <div>Item 7. Management&#8217;s Discussion and Analysis of Financial Condition</div><p>${filler("Revenue")} Total net sales were $391.0 billion.</p>
    <div>Item 7A. Quantitative</div></body></html>`;
  const text = htmlToText(html);
  it("turns HTML into text without the hidden XBRL header", () => {
    expect(text).not.toContain("hidden 999");
    expect(text).toContain("Management’s Discussion");
  });
  it("picks the real section, not the table of contents", () => {
    const sections = extractSections(text, "10-K");
    expect(sections.business).toContain("The Company sells devices");
    expect(sections.risks).toContain("Net sales fell 3%");
    expect(sections.risks).not.toContain("Unresolved");
    expect(sections.mdna).toContain("$391.0 billion");
  });
  it("extracts a readable fallback excerpt", () => {
    const sections = extractSections(text, "10-K");
    expect(excerpt(sections.business!, 300).length).toBeLessThanOrEqual(301);
  });
  it("keeps only grounded, advice-free bullets", () => {
    const source = "Total net sales were $391.0 billion, up 2% from 2024. iPhone sales were $201,183 million.";
    const kept = groundedBullets(source, [
      "Total net sales were $391.0 billion, up 2% from 2024.",
      "iPhone sales were $201,183 million.",
      "Sales rose 9% thanks to new markets.",
      "Investors should buy the stock now.",
      "short",
      42,
    ]);
    expect(kept).toEqual(["Total net sales were $391.0 billion, up 2% from 2024.", "iPhone sales were $201,183 million."]);
    expect(groundedBullets(source, "nope")).toEqual([]);
  });
});

describe("fourth-quarter sanity and excerpts", () => {
  it("skips a derived fourth quarter that is tiny next to the nine-month figure (restatement mismatch)", () => {
    const fin = buildFinancials({
      facts: {
        "us-gaap": {
          Revenues: {
            units: {
              USD: [
                fact("2023-10-01", "2024-09-30", 125_568_000, "10-K", "2025-11-25"),
                fact("2023-10-01", "2024-06-30", 119_933_000, "10-Q", "2024-08-06"),
                fact("2024-04-01", "2024-06-30", 48_793_000, "10-Q", "2024-08-06"),
              ],
            },
          },
        },
      },
    })!;
    const revenue = fin.rows.find((r) => r.id === "revenue")!;
    const index = fin.quarterly.findIndex((p) => p.end === "2024-09-30");
    expect(index < 0 || revenue.quarterly[index] === null).toBe(true);
  });
  it("leaves forward-looking boilerplate out of the fallback excerpt", () => {
    const text = [
      "This Annual Report on Form 10-K contains forward-looking statements based on expectations, estimates, and projections as of the date of this filing and actual results may differ.",
      "We seek to be the most customer-centric company and we serve consumers, sellers, developers, enterprises, and content creators through our online and physical stores.",
    ].join("\n");
    const out = excerpt(text);
    expect(out).not.toMatch(/forward-looking/);
    expect(out).toContain("customer-centric");
  });
});
