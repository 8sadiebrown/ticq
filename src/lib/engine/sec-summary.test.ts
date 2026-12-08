import { describe, expect, it } from "vitest";
import { extractSections } from "./sec";
import { buildPrompt, checkBullets, checkMeans, feedbackFor, parseRisks, sampleSection } from "./sec-summary";

const filler = (n: number, word = "customers") => `${"Our business depends on ".concat(word, " and many other things that matter. ").repeat(n)}`.trim();

describe("section extraction", () => {
  it("skips the table of contents and a cross-reference stub, and drops the heading tail", () => {
    const text = [
      "Item 7. Management’s Discussion and Analysis of Financial Condition and Results of Operations 20",
      "Item 8. Financial Statements 40",
      "Item 7. Management’s Discussion and",
      "Analysis of Financial Condition and Results of Operations",
      "Overview",
      filler(20),
      "Item 7A. Quantitative and Qualitative Disclosures About Market Risk",
      "Item 1A. Risk Factors",
      "The information required by this item is incorporated herein by reference to the Annual Report to Shareholders and the proxy statement, which you can find on our site and at the SEC website for review.",
      "Item 1B. Unresolved Staff Comments",
    ].join("\n");
    const found = extractSections(text, "10-K");
    expect(found.mdna?.startsWith("Overview")).toBe(true);
    expect(found.risks).toBeUndefined();
  });
});

describe("section sampling", () => {
  const mdna = [
    "Forward-Looking Statements",
    "This report contains forward-looking statements within the meaning of the Private Securities Litigation Reform Act of 1995 and many other words to make it long enough to count here.",
    "Overview",
    "Our primary source of revenue is the sale of products and services to customers around the world.",
    "Critical Accounting Estimates",
    filler(60, "estimates"),
    "Results of Operations",
    "North America sales increased 10% in 2025, primarily because of unit sales and advertising.",
    "AWS 107,556 128,725",
    "Guidance",
    "Net sales are expected to be between $173.5 billion and $178.5 billion.",
  ].join("\n");
  it("keeps results and outlook ahead of accounting estimates when the budget is tight", () => {
    const out = sampleSection("mdna", mdna + "\n" + Array.from({ length: 40 }, (_, i) => `Other Topic ${i}\n${filler(10, `topic${i}`)}`).join("\n"));
    expect(out).toContain("Results of Operations");
    expect(out).toContain("Net sales are expected to be between");
    expect(out).not.toContain("forward-looking statements within");
    expect(out.length).toBeLessThanOrEqual(21_000);
  });
});

describe("risk parsing", () => {
  const body = filler(8);
  const text = ["Risks Related to the Business", "We Depend on a Few Suppliers for Key Parts of Our Products", body, "•local economic and political conditions;", "Our Customers Are Concentrated in One Industry Which Is Slowing Down", body, "Stock Price Is Volatile", body].join("\n");
  it("finds titles, skips group labels, and keeps bullets in the body", () => {
    const risks = parseRisks(text);
    expect(risks.map((risk) => risk.heading)).toEqual(["We Depend on a Few Suppliers for Key Parts of Our Products", "Our Customers Are Concentrated in One Industry Which Is Slowing Down", "Stock Price Is Volatile"]);
    expect(risks[0].body.join(" ")).toContain("local economic");
  });
});

describe("bullet checks", () => {
  const source = "Net sales increased 12% to $716,924 million. AWS sales grew 20%. We sell products through stores and depend on third-party sellers for a large share of units.";
  it("keeps complete, grounded, specific bullets", () => {
    const { kept } = checkBullets("mdna", source, ["Net sales grew 12% to $716,924 million, with AWS sales up 20% for the year."]);
    expect(kept).toHaveLength(1);
  });
  it("does not call different figures with similar wording duplicates, and allows ordinary uses of sell and hold", () => {
    const text = "Net sales were $716,924 million in 2025. Operating income was $79,975 million in 2025. Developers sell apps and customers hold devices. Year ended December 31, 2025.";
    const out = checkBullets("mdna", text, [
      "Amazon reported net sales of $716,924 million for the year ended December 31, 2025, up from the year before.",
      "Amazon reported operating income of $79,975 million for the year ended December 31, 2025, up from the year before.",
      "Developers may stop wanting to sell apps, and customers who hold older devices might not upgrade as quickly as before.",
    ]);
    expect(out.kept).toHaveLength(3);
  });
  it("accepts a table figure restated in billions or millions, but not an invented one", () => {
    const table = "Net sales 637,959 716,924. Net sales increased 12% in 2025. Settlement of $1,805,000.";
    expect(checkBullets("mdna", table, ["Net sales rose 12% to $716.9 billion in 2025 from $638.0 billion the year before."]).kept).toHaveLength(1);
    expect(checkBullets("mdna", table, ["Net sales rose 12% to $720.1 billion in 2025 from $638.0 billion the year before."]).kept).toHaveLength(0);
    expect(checkBullets("mdna", table, ["The company paid a legal settlement of about $1.8 million during the year that just ended."]).kept).toHaveLength(1);
  });
  it("rejects fragments, ungrounded numbers, boilerplate, short risks, advice and duplicates", () => {
    const { kept, rejected } = checkBullets("risks", source, [
      "Foreign transactions present additional risks related to integration across different cultures",
      "The company faces geopolitical events including war and terrorism that matter to everyone in the business today.",
      "Third-party sellers supply a large share of units, so problems with them could hurt sales and customer trust directly.",
      "Third-party sellers supply a large share of units so problems with those sellers could hurt sales and customer trust.",
      "Sales could fall 45% if sellers leave the marketplace and customers stop trusting the delivery promise made online.",
      "Difficulty integrating under commercial agreements.",
      "Third-party sellers supply many units and any trouble with them could hurt sales and customer trust in the marketplace overall",
      "Investors should buy this stock because supply from third-party sellers is strong and keeps growing over time.",
    ]);
    expect(kept).toEqual(["Third-party sellers supply a large share of units, so problems with them could hurt sales and customer trust directly."]);
    const reasons = rejected.map((item) => item.reason).join("|");
    expect(reasons).toMatch(/bad ending/);
    expect(reasons).toMatch(/generic/);
    expect(reasons).toMatch(/duplicates/);
    expect(reasons).toMatch(/not in the filing/);
    expect(reasons).toMatch(/too short/);
    expect(reasons).toMatch(/advice/);
    expect(feedbackFor(rejected)).toContain("failed the checks");
  });
  it("accepts a plain educational line only", () => {
    expect(checkMeans("Segment results show which part of the business drives growth, so compare their margins over several reports.")).not.toBeNull();
    expect(checkMeans("Revenue grew 12% so this is worth a look.")).toBeNull();
    expect(checkMeans("You should buy shares when segment growth is strong and margins keep rising every quarter.")).toBeNull();
  });
  it("puts retry feedback in the prompt", () => {
    const prompt = buildPrompt({ company: "Acme", form: "10-K", filed: "2026-02-01", sections: [{ id: "risks", text: "RISK: x" }], feedback: { risks: "too generic" } });
    expect(prompt).toContain("Company: Acme");
    expect(prompt).toContain("rejected: too generic");
  });
});
