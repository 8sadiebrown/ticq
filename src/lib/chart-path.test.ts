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
  it("does not state a sample close as the live price", () => {
    const line = chartCloseLine("JPM", { sampleClose: 248.1, livePrice: 314.78 });
    expect(line).toContain("314.78");
    expect(line).toContain("sample");
    expect(line).not.toContain("last closed at 248.1");
    expect(chartCloseLine("JPM", { sampleClose: 248.1, livePrice: null })).toContain("last closed at 248.1 in this sample");
  });
});

describe("phone portfolio layout", () => {
  it("uses shrinkable columns and stacked holding cards on a phone", () => {
    const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
    const page = readFileSync(new URL("../app/(main)/portfolio/page.tsx", import.meta.url), "utf8");
    expect(css).toContain("minmax(0, 1fr)");
    expect(css).toContain("overflow-x: clip");
    expect(css).toMatch(/\.holdings-table\s*\{[^}]*display:\s*none/);
    expect(css).toMatch(/\.holdings-cards\s*\{[^}]*display:\s*grid/);
    expect(page).toContain("holdings-cards");
    expect(page).toContain('className="holdings-table"');
  });
});
