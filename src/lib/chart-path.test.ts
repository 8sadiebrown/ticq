import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { svgLinePath } from "./chart-path";
import { chartCloseLine } from "./format";

describe("chart path", () => {
  it("starts each segment with M when early values are null", () => {
    const path = svgLinePath([null, null, 10, 12, null, 8], (index) => index * 10, (value) => value);
    expect(path.startsWith("M")).toBe(true);
    expect(path.includes(" L")).toBe(true);
    expect(path.split("M")).toHaveLength(3);
  });
});

describe("chart copy", () => {
  it("keeps the live price and the last close apart, and never calls real history sample", () => {
    const line = chartCloseLine("JPM", { lastClose: 248.1, livePrice: 314.78 });
    expect(line).toContain("314.78");
    expect(line).toContain("latest bar ends at 248.10");
    expect(line).not.toContain("sample");
    expect(chartCloseLine("JPM", { lastClose: 248.1, livePrice: null })).toContain("last closed at 248.10");
    expect(chartCloseLine("JPM", {})).toContain("no price history");
  });
});

describe("phone portfolio layout", () => {
  it("uses shrinkable list rows for holdings on a phone", () => {
    const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
    const page = readFileSync(new URL("../app/(main)/portfolio/page.tsx", import.meta.url), "utf8");
    expect(css).toContain("minmax(0, 1fr)");
    expect(css).toContain("overflow-x: clip");
    expect(css).toMatch(/\.list-row\s*\{[^}]*min-width:\s*0/);
    expect(css).toMatch(/\.clamp-2\s*\{[^}]*-webkit-line-clamp:\s*2/);
    expect(page).toContain("list-row link-row");
    expect(page).toContain("row-sub clamp-2");
  });
});
