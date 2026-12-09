import { describe, expect, it } from "vitest";
import { resolveSymbol } from "./symbols";
import { parseLotsCsv } from "./lots";

describe("resolveSymbol", () => {
  it("maps company names to tickers, whatever the case", () => {
    expect(resolveSymbol("amazon")).toBe("AMZN");
    expect(resolveSymbol("Amazon")).toBe("AMZN");
    expect(resolveSymbol("google")).toBe("GOOGL");
    expect(resolveSymbol("Alphabet")).toBe("GOOGL");
    expect(resolveSymbol("facebook")).toBe("META");
  });
  it("leaves tickers and unknown words alone", () => {
    expect(resolveSymbol("amzn")).toBe("AMZN");
    expect(resolveSymbol("GOOG")).toBe("GOOG");
    expect(resolveSymbol("ZZZZ")).toBe("ZZZZ");
  });
});

describe("CSV import without a header row", () => {
  const today = "2026-12-08";
  it("reads ticker, shares, cost", () => {
    const out = parseLotsCsv("AMZN,5,180", today);
    expect(out.errors).toEqual([]);
    expect(out.rows).toMatchObject([{ ticker: "AMZN", shares: 5, price: 180, at: "" }]);
  });
  it("maps a company name to its ticker", () => {
    expect(parseLotsCsv("Amazon,5,180", today).rows[0].ticker).toBe("AMZN");
    expect(parseLotsCsv("google,3,150", today).rows[0].ticker).toBe("GOOGL");
  });
  it("reads the transaction format and a blank date", () => {
    const lots = parseLotsCsv("2026-03-12,AMZN,buy,5,180,0", today);
    expect(lots.mode).toBe("lots");
    expect(lots.rows).toMatchObject([{ ticker: "AMZN", side: "buy", shares: 5, price: 180, at: "2026-03-12" }]);
    expect(parseLotsCsv("AMZN,5,180,", today).rows[0].at).toBe("");
  });
  it("explains a row it cannot read instead of failing silently", () => {
    const out = parseLotsCsv("Foo Bar Baz,5,180", today);
    expect(out.rows).toEqual([]);
    expect(out.errors[0]).toMatch(/Row 1 could not be read: .*not a ticker or a company name/);
  });
  it("still reads a file with a header", () => {
    const out = parseLotsCsv("ticker,shares,cost_basis,purchase_date\nAmazon,5,180,2024-06-01", today);
    expect(out.rows).toMatchObject([{ ticker: "AMZN", shares: 5, price: 180, at: "2024-06-01" }]);
  });
});
