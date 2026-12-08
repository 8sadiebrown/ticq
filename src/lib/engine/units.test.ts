import { describe, expect, it } from "vitest";
import { friendlyDollars } from "./units";

describe("friendlyDollars", () => {
  it("turns thousands of millions into billions", () => {
    expect(friendlyDollars("Revenue was $716,924 million, up from $680,985 million.")).toBe("Revenue was $716.9 billion, up from $681 billion.");
  });
  it("moves millions up to trillions and thousands up to millions", () => {
    expect(friendlyDollars("Cap of $2,100,000 million")).toBe("Cap of $2.1 trillion");
    expect(friendlyDollars("$5,400 thousand")).toBe("$5.4 million");
  });
  it("leaves small amounts and other text alone", () => {
    expect(friendlyDollars("Net income $950 million, margin 12%, 1,200 million shares")).toBe("Net income $950 million, margin 12%, 1,200 million shares");
    expect(friendlyDollars("$12.5 billion")).toBe("$12.5 billion");
  });
});
