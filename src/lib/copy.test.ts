import { describe, expect, it } from "vitest";
import { ago, byline, cleanCopy, realUrl, sameText, stripSourceSuffix } from "./copy";
import { displaySummary } from "./finnhub/merge";
import { storyExplainer } from "./engine/explain";

describe("copy cleanup", () => {
  it("removes plumbing text and keeps the real sentence", () => {
    const raw = "Live from Reuters. No separate summary was published. This headline is live from Finnhub. A direct link names the company. An indirect link is a theme that can reach a holding through costs, customers, or rates. Oil rose 3%.";
    expect(cleanCopy(raw)).toBe("Oil rose 3%.");
    expect(cleanCopy("No separate summary was published.")).toBe("");
  });

  it("strips the publisher suffix from headlines", () => {
    expect(stripSourceSuffix("US removes tankers from list - Reuters", "Reuters")).toBe("US removes tankers from list");
    expect(stripSourceSuffix("Fed holds rates", "Reuters")).toBe("Fed holds rates");
  });

  it("never invents a summary", () => {
    expect(displaySummary("Apple raises guidance", "Apple raises guidance")).toBe("");
    expect(displaySummary("Apple raises guidance", "")).toBe("");
  });

  it("writes bylines and only real links", () => {
    const now = new Date("2026-12-08T12:00:00Z");
    expect(ago("2026-12-08T10:00:00Z", now)).toBe("2h");
    expect(byline("Reuters", "2026-12-08T11:30:00Z", now)).toBe("Reuters · 30m");
    expect(byline("Sample energy desk", "2026-12-08T11:30:00Z", now)).toBe("30m");
    expect(realUrl("https://example.com/ticq/x")).toBeNull();
    expect(realUrl("https://www.reuters.com/a")).toBe("https://www.reuters.com/a");
    expect(sameText("Fed holds rates.", "fed holds rates")).toBe(true);
    expect(sameText("Fed holds rates.", "")).toBe(false);
  });

  it("explains a themed headline in one cause-and-effect sentence", () => {
    const line = storyExplainer("Oil prices jump as OPEC cuts output", []);
    expect(line).toMatch(/fuel|oil/i);
    expect(line).not.toMatch(/headline is about/i);
  });
});
