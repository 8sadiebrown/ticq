import { describe, expect, it } from "vitest";
import { briefRelevance, filterBriefStories, summaryOffHeadline } from "./relevance";
import { parseSharedBriefScript } from "./brief-audio";

describe("7am Brief market-relevance filter", () => {
  const fed = { id: "fed", headline: "Morning Bid: The Fed after 'peak Trump'", summary: "If the Federal Reserve goes ahead with a rate hike tomorrow, against the president's wishes, it will be further evidence the world is past what Eurasia Group's Ian Bremmer calls \"peak Trump.\"" };
  const rba = { id: "rba", headline: "Australia's central bank keeps policy restrictive, markets eye earlier easing", summary: "Australia's central bank held its cash rate steady at 4.85% on Tuesday as expected." };
  const afd = { id: "afd", headline: "Germany's AfD bids for first far-right state government since World War Two", summary: "As MPs are returning back to the chamber, here’s a quick explainer on the procedure. In the first two rounds, an absolute majority of 42 is required to win the vote." };
  const cruise = { id: "cruise", headline: "Tom Cruise plans Golden Globes return five years after his protest", summary: "Tom Cruise is expected to attend the Golden Globe Awards in January after earning a surprise Best Actor nomination for his film Digger." };
  const shutdown = { id: "shutdown", headline: "As shutdown approaches, US House and Senate split over how to keep federal agencies afloat", summary: "The US Congress appeared split on Monday over how to avert a partial government shutdown at the end of this week…." };
  const poll = { id: "poll", headline: "Trump approval holds steady, rating on economy edges higher, Reuters/Ipsos poll finds", summary: "Americans' confidence in President Donald Trump's economic stewardship edged higher this month…." };

  it("keeps markets, central banks and market policy, and drops celebrity stories and junk summaries", () => {
    expect(filterBriefStories([fed, rba, afd, cruise, shutdown, poll]).map((s) => s.id)).toEqual(["fed", "rba", "shutdown", "poll"]);
    expect(briefRelevance(cruise).reason).toBe("off-topic headline");
    expect(briefRelevance(afd).reason).toBe("summary off headline");
  });

  it("drops sports and lifestyle headlines", () => {
    expect(briefRelevance({ headline: "Chiefs win Super Bowl in overtime thriller", summary: "The Kansas City Chiefs won the Super Bowl on Sunday night in a dramatic overtime finish." }).keep).toBe(false);
  });

  it("flags boilerplate summaries", () => {
    expect(summaryOffHeadline("Oil rises", "Subscribers enjoy immediate access to the complete video series.")).toBe(true);
  });

  it("lets a cached Gemini label tip borderline stories, but not rescue off-topic headlines", () => {
    const borderline = { id: "b", headline: "Court weighs challenge to new agency rule", summary: "A federal appeals court heard arguments on Tuesday over a new rule from a federal agency." };
    expect(briefRelevance(borderline, "relevant").keep).toBe(true);
    expect(briefRelevance(fed, "off-topic").keep).toBe(true);
    expect(briefRelevance(cruise, "relevant").keep).toBe(false);
  });
});

describe("readable brief", () => {
  it("splits a stored shared script into intro, stories and outro", () => {
    const script = "Good morning. This is your Ticq 7am Brief for Tuesday, December 8. First up. Morning Bid: The Fed after 'peak Trump'. The Fed may hike. Next. Oil settles lower. Brent fell. And last. Shutdown looms. Congress is split. That is your 7am Brief. Ticq is educational.";
    const parsed = parseSharedBriefScript(script);
    expect(parsed.intro).toBe("Good morning. This is your Ticq 7am Brief for Tuesday, December 8.");
    expect(parsed.stories.map((s) => s.headline)).toEqual(["Morning Bid: The Fed after 'peak Trump'.", "Oil settles lower.", "Shutdown looms."]);
    expect(parsed.stories[1].body).toBe("Brent fell.");
    expect(parsed.outro).toBe("That is your 7am Brief. Ticq is educational.");
  });
});
