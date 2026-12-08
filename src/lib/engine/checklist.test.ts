import { describe, expect, it } from "vitest";
import { buildChecklist } from "./checklist";
import type { Financials } from "./sec";

const fin: Financials = {
  name: "Example",
  currency: "USD",
  sharesOutstanding: null,
  annual: [{ end: "2024-12-31", start: null, label: "FY2024" }, { end: "2025-12-31", start: null, label: "FY2025" }],
  quarterly: [],
  rows: [
    { id: "revenue", label: "", unit: "usd", annual: [100e9, 110e9], annualYoy: [null, 0.1], quarterly: [], quarterlyYoy: [], tags: [], explain: "", lookFor: "" },
    { id: "netIncome", label: "", unit: "usd", annual: [-1e9, 12e9], annualYoy: [null, null], quarterly: [], quarterlyYoy: [], tags: [], explain: "", lookFor: "" },
    { id: "operatingCashFlow", label: "", unit: "usd", annual: [5e9, 18e9], annualYoy: [null, null], quarterly: [], quarterlyYoy: [], tags: [], explain: "", lookFor: "" },
    { id: "cash", label: "", unit: "usd", annual: [10e9, 20e9], annualYoy: [null, null], quarterly: [], quarterlyYoy: [], tags: [], explain: "", lookFor: "" },
    { id: "debt", label: "", unit: "usd", annual: [50e9, 60e9], annualYoy: [null, null], quarterly: [], quarterlyYoy: [], tags: [], explain: "", lookFor: "" },
    { id: "dilutedShares", label: "", unit: "shares", annual: [1.0e9, 0.95e9], annualYoy: [null, null], quarterly: [], quarterlyYoy: [], tags: [], explain: "", lookFor: "" },
  ],
};

describe("beginner checklist", () => {
  const items = buildChecklist({ fin, pe: 25.3, risks: ["Demand can fall in a recession."], news: [{ headline: "Example launches a product" }] });
  const find = (id: string) => items.find((item) => item.id === id)!;
  it("fills in the company's own figures", () => {
    expect(find("growth").finding).toContain("$110B in FY2025, +10.0% from the year before");
    expect(find("profit").finding).toContain("Profitable in 1 of the last 2");
    expect(find("debt").finding).toContain("3.0 times cash");
    expect(find("cashflow").finding).toContain("1.5 times earnings");
    expect(find("dilution").finding).toContain("-5.0%");
    expect(find("valuation").finding).toContain("25.3");
    expect(find("risks").finding).toContain("recession");
    expect(find("news").finding).toContain("1 news story");
  });
  it("never uses buy, sell or hold language", () => {
    const all = items.map((item) => `${item.question} ${item.finding ?? ""} ${item.why}`).join(" ");
    expect(all).not.toMatch(/\b(buy|sell|hold|recommend)\b/i);
  });
  it("leaves findings empty without data", () => {
    const empty = buildChecklist({ fin: null, pe: null, risks: [], news: [] });
    expect(empty.find((item) => item.id === "growth")?.finding).toBeNull();
    expect(empty.find((item) => item.id === "valuation")?.finding).toContain("No P/E");
  });
});
